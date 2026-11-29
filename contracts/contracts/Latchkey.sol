// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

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

    // ------------------------------------------------------------ modifiers
    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }
    modifier onlyKey() { if (msg.sender != owner && msg.sender != guardian) revert NotKey(); _; }
    modifier onlySelf() { if (msg.sender != address(this)) revert NotSelf(); _; }
    modifier notFrozen() { if (frozen) revert IsFrozen(); _; }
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
        address[] memory recipients_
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
        for (uint256 i; i < tokens_.length; i++) {
            dailyCap[tokens_[i]] = caps_[i];
            emit DailyCapSet(tokens_[i], caps_[i]);
        }
        for (uint256 i; i < recipients_.length; i++) {
            address r = recipients_[i];
            if (r == address(0) || r == address(this) || recipientActiveAt[r] != 0) revert BadParams();
            recipientActiveAt[r] = uint64(block.timestamp);
            emit RecipientAdded(r, uint64(block.timestamp), owner_);
        }
    }

    receive() external payable {
        emit Deposited(msg.sender, msg.value);
    }

    // ----------------------------------------------------------- recipients
    /// @notice Save a recipient or a spender. It becomes usable after `delay`.
    function addRecipient(address to) external onlyOwner notFrozen {
        if (to == address(0) || to == address(this)) revert BadParams();
        if (recipientActiveAt[to] != 0) revert AlreadySaved();
        uint64 at = uint64(block.timestamp) + delay;
        recipientActiveAt[to] = at;
        emit RecipientAdded(to, at, msg.sender);
    }

    /// @notice Remove a recipient, or cancel one that is still waiting. Either key can do it, any time.
    function removeRecipient(address to) external onlyKey {
        if (recipientActiveAt[to] == 0) revert NotSaved();
        delete recipientActiveAt[to];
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
        external onlyOwner notFrozen nonReentrant returns (bool sent, uint256 id)
    {
        if (amount == 0) revert BadParams();
        if (isActiveRecipient(to) && _fitsCap(token, amount)) {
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
        external onlyOwner notFrozen nonReentrant returns (bool granted, uint256 id)
    {
        _checkApproval(token, amount, duration);
        if (isActiveRecipient(spender) && duration <= maxApprovalDuration && _fitsCap(token, amount)) {
            spentOn[token][_today()] += amount;
            _approve(token, spender, amount, duration);
            return (true, 0);
        }
        return (false, _queue(Kind.Approve, token, spender, amount, duration, ""));
    }

    /// @notice Set an approval back to zero. Either key can do it, any time.
    function revokeApproval(address token, address spender) external onlyKey nonReentrant {
        _clearApproval(token, spender);
        emit ApprovalRevoked(token, spender, msg.sender);
    }

    /// @notice Anyone can set an expired approval back to zero.
    function expireApproval(address token, address spender) external nonReentrant {
        uint64 exp = approvalExpiry[token][spender];
        if (exp == 0) revert NoApproval();
        if (block.timestamp < exp) revert NotExpired();
        _clearApproval(token, spender);
        emit ApprovalRevoked(token, spender, msg.sender);
    }

    // ---------------------------------------------------------------- queue
    /// @notice Queue a change to this vault's own settings. It runs after the delay unless cancelled.
    /// `data` is a call to one of the set* functions below.
    function queueConfig(bytes calldata data) external onlyOwner notFrozen returns (uint256) {
        if (data.length < 4) revert BadParams();
        return _queue(Kind.Config, address(0), address(0), 0, 0, data);
    }

    /// @notice Either key can cancel a queued action, even while the vault is frozen.
    function cancel(uint256 id) external onlyKey {
        Action storage a = _actions[id];
        if (a.eta == 0) revert NoSuchAction();
        if (a.done || a.cancelled) revert NotPending();
        a.cancelled = true;
        emit Cancelled(id, msg.sender);
    }

    /// @notice Run a queued action once its time has come. Anyone can call it.
    function execute(uint256 id) external notFrozen nonReentrant {
        Action storage a = _actions[id];
        if (a.eta == 0) revert NoSuchAction();
        if (a.done || a.cancelled) revert NotPending();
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

    function getAction(uint256 id) external view returns (Action memory) {
        return _actions[id];
    }

    // --------------------------------------------------------------- freeze
    /// @notice Either key can freeze. While frozen nothing can be sent, approved, queued or run.
    function freeze() external onlyKey {
        if (!frozen) {
            frozen = true;
            ownerUnfreeze = false;
            guardianUnfreeze = false;
        }
        emit Frozen(msg.sender);
    }

    /// @notice Unfreezing needs both keys to call this.
    function requestUnfreeze() external onlyKey {
        if (!frozen) revert NotFrozen();
        if (msg.sender == owner) ownerUnfreeze = true; else guardianUnfreeze = true;
        emit UnfreezeRequested(msg.sender);
        if (ownerUnfreeze && guardianUnfreeze) {
            frozen = false;
            ownerUnfreeze = false;
            guardianUnfreeze = false;
            emit Unfrozen();
        }
    }

    // ------------------------------------------------------- tightening only
    /// @notice Lower a daily cap right away. Either key can do it. Raising a cap goes through the queue.
    function lowerDailyCap(address token, uint256 newCap) external onlyKey {
        if (newCap >= dailyCap[token]) revert BadParams();
        dailyCap[token] = newCap;
        emit DailyCapSet(token, newCap);
    }

    // -------------------------------------------- config, reachable by queue only
    function setDailyCap(address token, uint256 cap) external onlySelf {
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

    function setOwner(address o) external onlySelf {
        if (o == address(0) || o == guardian || o == address(this)) revert BadParams();
        owner = o;
        ownerUnfreeze = false;
        guardianUnfreeze = false;
        emit OwnerSet(o);
    }

    // ---------------------------------------------------------------- views
    function remainingToday(address token) external view returns (uint256) {
        uint256 cap = dailyCap[token];
        uint256 spent = spentOn[token][_today()];
        return cap > spent ? cap - spent : 0;
    }

    // ------------------------------------------------------------- internals
    function _today() private view returns (uint256) {
        return block.timestamp / 1 days;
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
        _actions[id] = Action(kind, false, false, eta, duration, token, to, amount, data);
        emit Queued(id, kind, token, to, amount, eta, msg.sender);
    }

    function _transfer(address token, address to, uint256 amount) private {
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
        emit ApprovalSet(token, spender, amount, exp);
    }

    function _clearApproval(address token, address spender) private {
        _callToken(token, abi.encodeWithSelector(0x095ea7b3, spender, 0));
        delete approvalExpiry[token][spender];
    }

    /// Calls a token that may return nothing (like USDT) or a bool.
    function _callToken(address token, bytes memory payload) private {
        if (token.code.length == 0) revert TransferFailed();
        (bool ok, bytes memory ret) = token.call(payload);
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
