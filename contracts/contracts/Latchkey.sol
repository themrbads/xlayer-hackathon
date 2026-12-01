// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Optional policy circuit: a TapeOut circuit that can only make the fast lane stricter. See `policyAllows`.
interface IProcessor {
    function eval(uint256 id, bytes calldata inputs) external view returns (bytes memory);
    function circuitInfo(uint256 id) external view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount);
    function netlist(uint256 id) external view returns (bytes memory);
}

/// @title Latchkey
/// @notice A vault for one owner and one guardian. Funds only leave quickly to saved
/// recipients under a daily cap. Everything else waits in a delay queue that either key can cancel.
/// UNAUDITED. Hackathon code. Do not put savings in it.
///
/// Holds the native coin and ERC-20 tokens. It does not accept NFTs and it does not
/// implement ERC-1271, so no off-chain signature can ever authorise a spend from it.
contract Latchkey {
    // ---------------------------------------------------------------- types
    enum Kind { Transfer, Approve, Config }

    struct Action {
        Kind kind;
        bool done;
        bool cancelled;
        bool held;       // a look-alike: waits for the guardian's release as well as the delay
        uint64 eta;
        uint64 duration; // Approve only: seconds the approval lasts once it runs
        address token;   // address(0) is the native coin
        address to;      // recipient, or the spender for Approve
        uint256 amount;
        bytes data;      // Config only: a call to this contract's own config functions
    }

    // ------------------------------------------------------------ constants
    uint64 public constant MIN_DELAY = 1 minutes;
    uint64 public constant MAX_DELAY = 30 days;
    uint64 public constant GRACE = 7 days;           // a queued action expires this long after its time
    uint64 public constant DURATION_LIMIT = 90 days; // hard ceiling for any approval
    uint64 public constant FRESH_FOR = 7 days;       // a recipient saved more recently than this is "new"
    uint64 public constant INCIDENT_FOR = 1 days;    // after an unfreeze the vault stays careful this long
    uint256 public constant MAX_SAVED = 32;          // saved recipients and spenders, so checks stay cheap
    uint256 public constant MAX_PAYEES = 32;         // past payees remembered for the look-alike check

    // ---------------------------------------------------------------- state
    address public owner;
    address public guardian;
    uint64 public delay;
    uint64 public maxApprovalDuration;
    bool public frozen;
    bool public ownerUnfreeze;
    bool public guardianUnfreeze;

    mapping(address => uint64) public recipientActiveAt;             // 0 means not saved
    mapping(address => uint256) public dailyCap;                     // per token, 0 means no fast sends
    mapping(address => mapping(uint256 => uint256)) public spentOn;  // token => UTC day => amount
    mapping(address => mapping(address => uint64)) public approvalExpiry; // token => spender => time
    mapping(address => bool) public paidBefore;                      // true once money has moved to this address
    bool public ownerIsAgent;          // the owner key is an AI agent; a human holds the guardian key
    uint64 public unfrozenAt;          // last time both keys unfroze the vault
    uint64 public lastEventBlock;      // the trail: newest block with an event from this vault

    // Lists, so the app can read the whole vault in a few calls instead of replaying every block.
    address[] private _saved;
    mapping(address => uint256) private _savedPos;   // index + 1
    address[] private _payees;                        // first MAX_PAYEES addresses ever paid
    address[] private _tokens;                        // every token this vault has a cap for or has moved
    mapping(address => bool) private _knownToken;
    bytes32[] private _approvalKeys;
    mapping(bytes32 => uint256) private _approvalPos; // index + 1
    mapping(bytes32 => address[2]) private _approvalPair;

    // Optional TapeOut policy circuit (processor 0 means none).
    address public policyProcessor;
    uint256 public policyCircuit;
    bytes32 public policyNetlistHash; // the circuit as it was when the policy was set

    mapping(uint256 => Action) private _actions;
    uint256 public nextActionId;

    uint256 private _lock = 1;

    // --------------------------------------------------------------- events
    event Deposited(address indexed from, uint256 amount);
    event RecipientAdded(address indexed to, uint64 activeAt, address indexed by);
    event RecipientRemoved(address indexed to, address indexed by);
    event Sent(address indexed token, address indexed to, uint256 amount);
    event ApprovalSet(address indexed token, address indexed spender, uint256 amount, uint64 expiry);
    event ApprovalRevoked(address indexed token, address indexed spender, address indexed by);
    event Queued(uint256 indexed id, Kind kind, address token, address to, uint256 amount, uint64 eta, address by);
    event Cancelled(uint256 indexed id, address indexed by);
    event Executed(uint256 indexed id, address indexed by);
    event Frozen(address indexed by);
    event UnfreezeRequested(address indexed by);
    event Unfrozen();
    event DailyCapSet(address indexed token, uint256 cap);
    event DelaySet(uint64 delay);
    event MaxApprovalDurationSet(uint64 duration);
    event GuardianSet(address indexed guardian);
    event OwnerSet(address indexed owner);
    event PolicySet(address indexed processor, uint256 circuit, bytes32 netlistHash);
    event Trail(uint64 previousBlock);  // once per block with events: walk back to read history fast
    event LookalikeHeld(uint256 indexed id, address indexed to, address indexed twin);
    event LookalikeSaved(address indexed to, address indexed twin);
    event Released(uint256 indexed id, address indexed by);
    event AgentModeSet(bool on, address indexed by);

    // --------------------------------------------------------------- errors
    error NotOwner();
    error NotKey();
    error NotSelf();
    error IsFrozen();
    error NotFrozen();
    error Reentrant();
    error BadParams();
    error AlreadySaved();
    error NotSaved();
    error UnlimitedApproval();
    error NoApproval();
    error NotExpired();
    error NoSuchAction();
    error NotPending();
    error TooEarly();
    error Expired();
    error TransferFailed();
    error NotGuardian();
    error Held();
    error TooMany();

    // ------------------------------------------------------------ modifiers
    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }
    modifier onlyKey() { if (msg.sender != owner && msg.sender != guardian) revert NotKey(); _; }
    modifier onlySelf() { if (msg.sender != address(this)) revert NotSelf(); _; }
    modifier notFrozen() { if (frozen) revert IsFrozen(); _; }
    modifier onlyGuardian() { if (msg.sender != guardian) revert NotGuardian(); _; }
    /// Leaves a pointer to the previous block with events, so history can be read backwards one block at a time.
    modifier trail() { _trail(); _; }
    modifier nonReentrant() {
        if (_lock != 1) revert Reentrant();
        _lock = 2;
        _;
        _lock = 1;
    }

    // ---------------------------------------------------------- constructor
    /// @param tokens_ tokens that get a daily cap from the start (address(0) is the native coin)
    /// @param caps_ the daily cap for each token above
    /// @param recipients_ recipients that are active immediately. Later additions wait for `delay_`.
    constructor(
        address owner_,
        address guardian_,
        uint64 delay_,
        uint64 maxApprovalDuration_,
        address[] memory tokens_,
        uint256[] memory caps_,
        address[] memory recipients_,
        address policyProcessor_,
        uint256 policyCircuit_,
        bool ownerIsAgent_
    ) {
        if (owner_ == address(0) || guardian_ == address(0) || owner_ == guardian_) revert BadParams();
        if (owner_ == address(this) || guardian_ == address(this)) revert BadParams();
        if (delay_ < MIN_DELAY || delay_ > MAX_DELAY) revert BadParams();
        if (maxApprovalDuration_ == 0 || maxApprovalDuration_ > DURATION_LIMIT) revert BadParams();
        if (tokens_.length != caps_.length) revert BadParams();
        owner = owner_;
        guardian = guardian_;
        delay = delay_;
        maxApprovalDuration = maxApprovalDuration_;
        nextActionId = 1; // id 0 means "nothing was queued"
        _trail();
        _setPolicy(policyProcessor_, policyCircuit_);
        if (ownerIsAgent_) { ownerIsAgent = true; emit AgentModeSet(true, owner_); }
        for (uint256 i; i < tokens_.length; i++) {
            _noteToken(tokens_[i]);
            dailyCap[tokens_[i]] = caps_[i];
            emit DailyCapSet(tokens_[i], caps_[i]);
        }
        for (uint256 i; i < recipients_.length; i++) {
            address r = recipients_[i];
            if (r == address(0) || r == address(this) || recipientActiveAt[r] != 0) revert BadParams();
            _save(r, uint64(block.timestamp));
            emit RecipientAdded(r, uint64(block.timestamp), owner_);
        }
    }

    /// A deposit sent with the 2,300-gas stipend of Solidity's transfer() is accepted but skips the trail.
    receive() external payable {
        if (gasleft() > 30_000) _trail();
        emit Deposited(msg.sender, msg.value);
    }

    // ----------------------------------------------------------- recipients
    /// @notice Save a recipient or a spender. It becomes usable after `delay`.
    /// A look-alike of a saved address or a past payee is still saved, but loudly, so the guardian can remove it.
    function addRecipient(address to) external onlyOwner notFrozen trail {
        if (to == address(0) || to == address(this)) revert BadParams();
        if (recipientActiveAt[to] != 0) revert AlreadySaved();
        address twin = twinOf(to);
        uint64 at = uint64(block.timestamp) + delay;
        _save(to, at);
        emit RecipientAdded(to, at, msg.sender);
        if (twin != address(0)) emit LookalikeSaved(to, twin);
    }

    /// @notice Remove a recipient, or cancel one that is still waiting. Either key can do it, any time.
    function removeRecipient(address to) external onlyKey trail {
        if (recipientActiveAt[to] == 0) revert NotSaved();
        delete recipientActiveAt[to];
        uint256 pos = _savedPos[to];
        address last = _saved[_saved.length - 1];
        _saved[pos - 1] = last;
        _savedPos[last] = pos;
        _saved.pop();
        delete _savedPos[to];
        emit RecipientRemoved(to, msg.sender);
    }

    function isActiveRecipient(address to) public view returns (bool) {
        uint64 at = recipientActiveAt[to];
        return at != 0 && block.timestamp >= at;
    }

    // ----------------------------------------------------------------- send
    /// @notice Send to a saved, active recipient within today's cap, or else put the send in the delay queue.
    /// @return sent true if the funds moved now
    /// @return id the queue id when it was queued, otherwise 0
    function send(address token, address to, uint256 amount)
        external onlyOwner notFrozen nonReentrant trail returns (bool sent, uint256 id)
    {
        if (amount == 0) revert BadParams();
        if (isActiveRecipient(to) && _fitsCap(token, amount) && twinOf(to) == address(0)
            && policyAllows(token, to, amount)) {
            spentOn[token][_today()] += amount;
            _transfer(token, to, amount);
            emit Sent(token, to, amount);
            return (true, 0);
        }
        return (false, _queue(Kind.Transfer, token, to, amount, 0, ""));
    }

    // ------------------------------------------------------------ approvals
    /// @notice Let a saved spender pull up to `amount` of `token` for `duration` seconds.
    /// An approval counts against today's cap when it is granted. Unlimited approvals are refused.
    /// Anything outside the fast rules is put in the delay queue.
    function approveSpender(address token, address spender, uint256 amount, uint64 duration)
        external onlyOwner notFrozen nonReentrant trail returns (bool granted, uint256 id)
    {
        _checkApproval(token, amount, duration);
        if (!ownerIsAgent && isActiveRecipient(spender) && duration <= maxApprovalDuration && _fitsCap(token, amount)
            && twinOf(spender) == address(0) && _policy(token, spender, amount, true)) {
            spentOn[token][_today()] += amount;
            _approve(token, spender, amount, duration);
            return (true, 0);
        }
        return (false, _queue(Kind.Approve, token, spender, amount, duration, ""));
    }

    /// @notice Set an approval back to zero. Either key can do it, any time.
    function revokeApproval(address token, address spender) external onlyKey nonReentrant trail {
        _clearApproval(token, spender);
        emit ApprovalRevoked(token, spender, msg.sender);
    }

    /// @notice Anyone can set an expired approval back to zero.
    function expireApproval(address token, address spender) external nonReentrant trail {
        uint64 exp = approvalExpiry[token][spender];
        if (exp == 0) revert NoApproval();
        if (block.timestamp < exp) revert NotExpired();
        _clearApproval(token, spender);
        emit ApprovalRevoked(token, spender, msg.sender);
    }

    // ---------------------------------------------------------------- queue
    /// @notice Queue a change to this vault's own settings. It runs after the delay unless cancelled.
    /// `data` is a call to one of the set* functions below.
    function queueConfig(bytes calldata data) external onlyOwner notFrozen trail returns (uint256) {
        if (data.length < 4) revert BadParams();
        return _queue(Kind.Config, address(0), address(0), 0, 0, data);
    }

    /// @notice Either key can cancel a queued action, even while the vault is frozen.
    function cancel(uint256 id) external onlyKey trail {
        Action storage a = _actions[id];
        if (a.eta == 0) revert NoSuchAction();
        if (a.done || a.cancelled) revert NotPending();
        a.cancelled = true;
        emit Cancelled(id, msg.sender);
    }

    /// @notice Run a queued action once its time has come. Anyone can call it.
    function execute(uint256 id) external notFrozen nonReentrant trail {
        Action storage a = _actions[id];
        if (a.eta == 0) revert NoSuchAction();
        if (a.done || a.cancelled) revert NotPending();
        if (a.held) revert Held();
        if (block.timestamp < a.eta) revert TooEarly();
        if (block.timestamp > uint256(a.eta) + GRACE) revert Expired();
        a.done = true;
        if (a.kind == Kind.Transfer) {
            _transfer(a.token, a.to, a.amount);
            emit Sent(a.token, a.to, a.amount);
        } else if (a.kind == Kind.Approve) {
            _approve(a.token, a.to, a.amount, a.duration);
        } else {
            (bool ok, bytes memory ret) = address(this).call(a.data);
            if (!ok) {
                assembly { revert(add(ret, 32), mload(ret)) }
            }
        }
        emit Executed(id, msg.sender);
    }

    /// @notice The guardian lets a held look-alike action run once its delay is over. The owner cannot do this alone.
    function release(uint256 id) external onlyGuardian trail {
        Action storage a = _actions[id];
        if (a.eta == 0) revert NoSuchAction();
        if (a.done || a.cancelled || !a.held) revert NotPending();
        a.held = false;
        emit Released(id, msg.sender);
    }

    function getAction(uint256 id) external view returns (Action memory) {
        return _actions[id];
    }

    /// @notice Up to `count` actions, newest first, starting at `fromId` (0 means the newest).
    function getActions(uint256 fromId, uint256 count) external view returns (uint256[] memory ids, Action[] memory list) {
        uint256 top = fromId == 0 || fromId >= nextActionId ? nextActionId - 1 : fromId;
        uint256 n = count < top ? count : top;
        ids = new uint256[](n);
        list = new Action[](n);
        for (uint256 i; i < n; i++) { ids[i] = top - i; list[i] = _actions[top - i]; }
    }

    // --------------------------------------------------------------- freeze
    /// @notice Either key can freeze. While frozen nothing can be sent, approved, queued or run.
    function freeze() external onlyKey trail {
        if (!frozen) {
            frozen = true;
            ownerUnfreeze = false;
            guardianUnfreeze = false;
        }
        emit Frozen(msg.sender);
    }

    /// @notice Unfreezing needs both keys to call this.
    function requestUnfreeze() external onlyKey trail {
        if (!frozen) revert NotFrozen();
        if (msg.sender == owner) ownerUnfreeze = true; else guardianUnfreeze = true;
        emit UnfreezeRequested(msg.sender);
        if (ownerUnfreeze && guardianUnfreeze) {
            frozen = false;
            ownerUnfreeze = false;
            guardianUnfreeze = false;
            unfrozenAt = uint64(block.timestamp);
            emit Unfrozen();
        }
    }

    // ------------------------------------------------------- tightening only
    /// @notice Lower a daily cap right away. Either key can do it. Raising a cap goes through the queue.
    function lowerDailyCap(address token, uint256 newCap) external onlyKey trail {
        if (newCap >= dailyCap[token]) revert BadParams();
        dailyCap[token] = newCap;
        emit DailyCapSet(token, newCap);
    }

    /// @notice Mark the owner key as an AI agent. Either key, at once. Turning it off goes through the queue.
    function markOwnerAsAgent() external onlyKey trail {
        if (ownerIsAgent) revert BadParams();
        ownerIsAgent = true;
        emit AgentModeSet(true, msg.sender);
    }

    // -------------------------------------------- config, reachable by queue only
    function setDailyCap(address token, uint256 cap) external onlySelf {
        _noteToken(token);
        dailyCap[token] = cap;
        emit DailyCapSet(token, cap);
    }

    function setDelay(uint64 newDelay) external onlySelf {
        if (newDelay < MIN_DELAY || newDelay > MAX_DELAY) revert BadParams();
        delay = newDelay;
        emit DelaySet(newDelay);
    }

    function setMaxApprovalDuration(uint64 d) external onlySelf {
        if (d == 0 || d > DURATION_LIMIT) revert BadParams();
        maxApprovalDuration = d;
        emit MaxApprovalDurationSet(d);
    }

    function setGuardian(address g) external onlySelf {
        if (g == address(0) || g == owner || g == address(this)) revert BadParams();
        guardian = g;
        ownerUnfreeze = false;
        guardianUnfreeze = false;
        emit GuardianSet(g);
    }

    function setAgentMode(bool on) external onlySelf {
        ownerIsAgent = on;
        emit AgentModeSet(on, msg.sender);
    }

    /// @param processor a TapeOut processor, or address(0) to remove the policy
    function setPolicy(address processor, uint256 circuit) external onlySelf {
        _setPolicy(processor, circuit);
    }

    function setOwner(address o) external onlySelf {
        if (o == address(0) || o == guardian || o == address(this)) revert BadParams();
        owner = o;
        ownerUnfreeze = false;
        guardianUnfreeze = false;
        emit OwnerSet(o);
    }

    // ---------------------------------------------------------------- policy
    /// Input bits given to the policy circuit (one byte, least significant bit first, as TAP-02 packs them).
    /// Bits 0 and 1 mean what they meant in version 1, so a 2-input circuit still works.
    uint8 public constant BIT_BIG = 1;       // amount is more than half of what the vault holds of that asset
    uint8 public constant BIT_FIRST = 2;     // nothing has been paid to this address before
    uint8 public constant BIT_TWIN = 4;      // the address looks like a saved address or a past payee, but is not it
    uint8 public constant BIT_HEAVY = 8;     // after this, more than half of today's cap is used
    uint8 public constant BIT_FRESH = 16;    // the address was saved less than 7 days ago
    uint8 public constant BIT_APPROVE = 32;  // this is an approval, not a payment
    uint8 public constant BIT_AGENT = 64;    // the owner key is an AI agent
    uint8 public constant BIT_INCIDENT = 128;// the vault was unfrozen less than a day ago

    /// @notice The facts about a send, packed as the policy circuit's input byte. Anyone can read them,
    /// so anyone can replay the circuit's decision.
    function policyInputs(address token, address to, uint256 amount, bool isApproval) public view returns (uint8 bits) {
        uint256 held = token == address(0) ? address(this).balance : _balanceOf(token);
        uint256 cap = dailyCap[token];
        uint64 savedAt = recipientActiveAt[to];
        if (amount > held / 2) bits |= BIT_BIG;
        if (!paidBefore[to]) bits |= BIT_FIRST;
        if (twinOf(to) != address(0)) bits |= BIT_TWIN;
        if (cap != 0 && (spentOn[token][_today()] + amount) * 2 > cap) bits |= BIT_HEAVY;
        if (savedAt == 0 || block.timestamp < uint256(savedAt) + FRESH_FOR) bits |= BIT_FRESH;
        if (isApproval) bits |= BIT_APPROVE;
        if (ownerIsAgent) bits |= BIT_AGENT;
        if (unfrozenAt != 0 && block.timestamp < uint256(unfrozenAt) + INCIDENT_FOR) bits |= BIT_INCIDENT;
    }

    /// @notice Asks the policy circuit whether a payment may use the fast lane. With no policy this is always true.
    /// The fast lane also needs the saved address, the daily cap and no look-alike, so a circuit can only add
    /// limits. It can never open anything up. If the circuit fails or has changed, the answer is no, and
    /// the send simply waits in the queue.
    function policyAllows(address token, address to, uint256 amount) public view returns (bool) {
        return _policy(token, to, amount, false);
    }

    function _policy(address token, address to, uint256 amount, bool isApproval) private view returns (bool) {
        address p = policyProcessor;
        if (p == address(0)) return true;
        uint8 bits = policyInputs(token, to, amount, isApproval);
        try IProcessor(p).netlist(policyCircuit) returns (bytes memory nl) {
            if (keccak256(nl) != policyNetlistHash) return false;
        } catch { return false; }
        try IProcessor(p).eval(policyCircuit, abi.encodePacked(bits)) returns (bytes memory out) {
            return out.length > 0 && (uint8(out[0]) & 1) == 1;
        } catch { return false; }
    }

    // ------------------------------------------------------------ look-alikes
    /// @notice A saved address or past payee that `to` imitates: same first 4 and last 4 hex characters,
    /// different middle. This is the shape of an address-poisoning attack. Returns address(0) if none.
    function twinOf(address to) public view returns (address) {
        uint160 t = uint160(to);
        uint256 n = _saved.length;
        for (uint256 i; i < n; i++) if (_looksLike(t, _saved[i])) return _saved[i];
        n = _payees.length;
        for (uint256 i; i < n; i++) if (_looksLike(t, _payees[i])) return _payees[i];
        return address(0);
    }

    function _looksLike(uint160 t, address other) private pure returns (bool) {
        uint160 o = uint160(other);
        return t != o && (t >> 144) == (o >> 144) && (t & 0xffff) == (o & 0xffff);
    }

    // ---------------------------------------------------------------- views
    /// @notice Saved recipients and spenders, with the time each one becomes usable.
    function savedList() external view returns (address[] memory list, uint64[] memory activeAt) {
        list = _saved;
        activeAt = new uint64[](list.length);
        for (uint256 i; i < list.length; i++) activeAt[i] = recipientActiveAt[list[i]];
    }

    function payeeList() external view returns (address[] memory) { return _payees; }

    function tokenList() external view returns (address[] memory) { return _tokens; }

    /// @notice Live approvals: token, spender and expiry.
    function approvalList() external view returns (address[] memory tokens, address[] memory spenders, uint64[] memory expiries) {
        uint256 n = _approvalKeys.length;
        tokens = new address[](n); spenders = new address[](n); expiries = new uint64[](n);
        for (uint256 i; i < n; i++) {
            address[2] memory pr = _approvalPair[_approvalKeys[i]];
            tokens[i] = pr[0]; spenders[i] = pr[1]; expiries[i] = approvalExpiry[pr[0]][pr[1]];
        }
    }

    function remainingToday(address token) external view returns (uint256) {
        uint256 cap = dailyCap[token];
        uint256 spent = spentOn[token][_today()];
        return cap > spent ? cap - spent : 0;
    }

    // ------------------------------------------------------------- internals
    function _today() private view returns (uint256) {
        return block.timestamp / 1 days;
    }

    function _trail() private {
        uint64 b = uint64(block.number);
        if (b != lastEventBlock) {
            emit Trail(lastEventBlock);
            lastEventBlock = b;
        }
    }

    function _save(address r, uint64 at) private {
        if (_saved.length >= MAX_SAVED) revert TooMany();
        recipientActiveAt[r] = at;
        _saved.push(r);
        _savedPos[r] = _saved.length;
    }

    function _noteToken(address token) private {
        if (!_knownToken[token]) { _knownToken[token] = true; _tokens.push(token); }
    }

    function _setPolicy(address processor, uint256 circuit) private {
        if (processor == address(0)) {
            policyProcessor = address(0); policyCircuit = 0; policyNetlistHash = bytes32(0);
            emit PolicySet(address(0), 0, bytes32(0));
            return;
        }
        if (processor.code.length == 0) revert BadParams();
        (uint32 nIn, uint32 nOut, uint32 nState,) = IProcessor(processor).circuitInfo(circuit);
        if (nIn > 8 || nOut != 1 || nState != 0) revert BadParams(); // one byte in, one bit out, no memory
        bytes32 h = keccak256(IProcessor(processor).netlist(circuit));
        policyProcessor = processor; policyCircuit = circuit; policyNetlistHash = h;
        emit PolicySet(processor, circuit, h);
    }

    function _balanceOf(address token) private view returns (uint256 b) {
        (bool ok, bytes memory ret) = token.staticcall(abi.encodeWithSelector(0x70a08231, address(this)));
        if (ok && ret.length >= 32) b = abi.decode(ret, (uint256));
    }

    function _fitsCap(address token, uint256 amount) private view returns (bool) {
        uint256 cap = dailyCap[token];
        return cap != 0 && spentOn[token][_today()] + amount <= cap;
    }

    function _checkApproval(address token, uint256 amount, uint64 duration) private pure {
        if (token == address(0) || amount == 0 || duration == 0 || duration > DURATION_LIMIT) revert BadParams();
        if (amount == type(uint256).max) revert UnlimitedApproval();
    }

    function _queue(Kind kind, address token, address to, uint256 amount, uint64 duration, bytes memory data)
        private returns (uint256 id)
    {
        if (kind == Kind.Transfer) {
            if (to == address(0)) revert BadParams();
        } else if (kind == Kind.Approve) {
            _checkApproval(token, amount, duration);
        }
        id = nextActionId++;
        uint64 eta = uint64(block.timestamp) + delay;
        address twin = kind == Kind.Config ? address(0) : twinOf(to);
        _actions[id] = Action(kind, false, false, twin != address(0), eta, duration, token, to, amount, data);
        emit Queued(id, kind, token, to, amount, eta, msg.sender);
        if (twin != address(0)) emit LookalikeHeld(id, to, twin);
    }

    function _transfer(address token, address to, uint256 amount) private {
        if (!paidBefore[to]) {
            paidBefore[to] = true;
            if (_payees.length < MAX_PAYEES) _payees.push(to);
        }
        _noteToken(token);
        if (token == address(0)) {
            (bool ok,) = to.call{value: amount}("");
            if (!ok) revert TransferFailed();
        } else {
            _callToken(token, abi.encodeWithSelector(0xa9059cbb, to, amount)); // transfer(address,uint256)
        }
    }

    function _approve(address token, address spender, uint256 amount, uint64 duration) private {
        _callToken(token, abi.encodeWithSelector(0x095ea7b3, spender, 0)); // some tokens need a zero first
        _callToken(token, abi.encodeWithSelector(0x095ea7b3, spender, amount));
        uint64 exp = uint64(block.timestamp) + duration;
        approvalExpiry[token][spender] = exp;
        _noteToken(token);
        bytes32 k = keccak256(abi.encode(token, spender));
        if (_approvalPos[k] == 0) {
            _approvalKeys.push(k);
            _approvalPos[k] = _approvalKeys.length;
            _approvalPair[k] = [token, spender];
        }
        emit ApprovalSet(token, spender, amount, exp);
    }

    function _clearApproval(address token, address spender) private {
        _callToken(token, abi.encodeWithSelector(0x095ea7b3, spender, 0));
        delete approvalExpiry[token][spender];
        bytes32 k = keccak256(abi.encode(token, spender));
        uint256 pos = _approvalPos[k];
        if (pos != 0) {
            bytes32 last = _approvalKeys[_approvalKeys.length - 1];
            _approvalKeys[pos - 1] = last;
            _approvalPos[last] = pos;
            _approvalKeys.pop();
            delete _approvalPos[k];
            delete _approvalPair[k];
        }
    }

    /// Calls a token that may return nothing (like USDT) or a bool.
    function _callToken(address token, bytes memory payload) private {
        if (token.code.length == 0) revert TransferFailed();
        (bool ok, bytes memory ret) = token.call(payload);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
