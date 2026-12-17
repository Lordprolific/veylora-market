// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IFeeToken {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address user) external view returns (uint256);
}

/// Public directory only. No access to Vault secrets, notes or balances.
/// A fee unit is a deployment-time price in the selected ERC20's smallest units.
/// No external price feed or admin price overrides.
contract VeyLoraNames {
    IFeeToken public immutable token;
    address public immutable treasury;
    uint256 public immutable unit;
    uint256 public constant GRACE = 30 days;
    struct Lease { address holder; uint64 expires; uint64 version; string hype; string usdc; }
    mapping(bytes32 => Lease) private leases;
    mapping(address => mapping(bytes32 => uint256)) public commitments;

    event Updated(bytes32 indexed id, address indexed holder, uint64 expires, uint64 version, uint256 fee);
    constructor(IFeeToken currency, address recipient, uint256 feeUnit) {
        require(address(currency).code.length != 0 && recipient != address(0) && recipient != address(this));
        require(feeUnit > 0 && feeUnit <= type(uint128).max);
        token = currency;
        treasury = recipient;
        unit = feeUnit;
    }
    function key(string calldata name) public pure returns (bytes32) {
        bytes calldata s = bytes(name);
        require(s.length >= 3 && s.length <= 20, "Length");
        for (uint i; i < s.length; i++) {
            bytes1 c = s[i];
            require((c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "_", "Character");
        }
        bytes32 id = keccak256(s);
        require(id != keccak256("veylora") && id != keccak256("veyloramarket") &&
            id != keccak256("admin") && id != keccak256("support") && id != keccak256("official"), "Reserved");
        return id;
    }
    function price(string calldata name, uint8 months_) public view returns (uint256) {
        key(name);
        require(months_ == 6 || months_ == 12 || months_ == 24, "Term");
        uint n = bytes(name).length;
        // 25 bps on the lease only, rounded up once.
        return (unit * (n == 3 ? 50 : n == 4 ? 15 : 5) * months_ * 10025 + 119999) / 120000;
    }
    function lookup(string calldata name, bool usdc) external view returns (address, uint64, uint64, string memory) {
        Lease storage r = leases[key(name)];
        return (r.holder, r.expires, r.version, block.timestamp >= r.expires ? "" : usdc ? r.usdc : r.hype);
    }
    function commit(bytes32 digest) external {
        commitments[msg.sender][digest] = block.timestamp;
    }
    function register(string calldata name, uint8 months_, bool usdc, string calldata tag, bytes32 salt) external {
        bytes32 id = key(name);
        Lease storage r = leases[id];
        require(r.holder == address(0) || block.timestamp >= r.expires + GRACE, "Taken");
        bytes32 digest = keccak256(abi.encode(name, months_, usdc, tag, salt, msg.sender));
        uint start = commitments[msg.sender][digest];
        require(start != 0 && block.timestamp >= start + 10 && block.timestamp <= start + 1 hours, "Commit");
        delete commitments[msg.sender][digest];
        delete r.hype;
        delete r.usdc;
        r.holder = msg.sender;
        r.expires = uint64(block.timestamp + months_ * uint256(365 days) / 12);
        _link(r, usdc, tag);
        _collect(id, r, price(name, months_));
    }
    function renew(string calldata name, uint8 months_, uint64 expectedExpiry) external {
        bytes32 id = key(name);
        Lease storage r = leases[id];
        require(msg.sender == r.holder && block.timestamp < r.expires + GRACE && expectedExpiry == r.expires, "Unavailable");
        r.expires = uint64((block.timestamp > r.expires ? block.timestamp : r.expires) + months_ * uint256(365 days) / 12);
        _collect(id, r, price(name, months_));
    }
    function link(string calldata name, bool usdc, string calldata tag, uint64 expectedVersion) external {
        bytes32 id = key(name);
        Lease storage r = leases[id];
        require(r.holder == msg.sender && block.timestamp < r.expires && expectedVersion == r.version, "Unavailable");
        _link(r, usdc, tag);
        emit Updated(id, r.holder, r.expires, r.version, 0);
    }
    function _link(Lease storage r, bool usdc, string calldata tag) private {
        bytes calldata s = bytes(tag);
        require(s.length == 1676 && bytes10(s[:10]) == bytes10("veylorar2."), "Tag");
        if (usdc) r.usdc = tag;
        else r.hype = tag;
        r.version++;
    }
    function _collect(bytes32 id, Lease storage r, uint fee) private {
        uint beforeBalance = token.balanceOf(treasury);
        require(token.transferFrom(msg.sender, treasury, fee) && token.balanceOf(treasury) == beforeBalance + fee, "Payment");
        emit Updated(id, r.holder, r.expires, r.version, fee);
    }
}
