// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface Token {
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
}
interface PriceFeed {
    function decimals() external view returns (uint8);
    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80);
}

contract VeyLoraNames {
    Token public constant token = Token(0xDC81D7174281d124613b2F3ADd080077F776575D);
    address public immutable treasury;
    PriceFeed public immutable feed;
    struct Lease { address owner; uint256 expiry; uint256 generation; }
    mapping(string => Lease) public leases;
    mapping(bytes32 => string) private tags;
    event Leased(string name, address indexed owner, uint256 expiry, uint256 paid);
    event Linked(string name, address indexed asset);
    constructor(address recipient, PriceFeed oracle) {
        require(block.chainid == 99901 && recipient != address(0) && recipient != address(this));
        require(oracle.decimals() == 8);
        treasury = recipient;
        feed = oracle;
    }

    function cents(string memory name, uint8 months_) public pure returns (uint256) {
        bytes memory b = bytes(name);
        uint256 n = b.length;
        require(n > 0 && n <= 32);
        for (uint256 i; i < n; ++i)
            require((b[i] >= 'a' && b[i] <= 'z') || (b[i] >= '0' && b[i] <= '9'));
        uint256 annual = n == 1 ? 10000 : n == 2 ? 5000 : n == 3 ? 1500 : n == 4 ? 500 : 200;
        require(months_ == 6 || months_ == 12 || months_ == 24 || months_ == 36);
        uint256 factor = months_ == 6 ? 125 : months_ == 12 ? 200 : months_ == 24 ? 350 : 500;
        return (annual * factor + 100) / 200;
    }

    function quote(string memory name, uint8 months_) public view returns (uint256) {
        (uint80 round, int256 price,, uint256 updated, uint80 answered) = feed.latestRoundData();
        require(round != 0 && answered >= round && price > 0 && updated > 0 &&
            updated <= block.timestamp && block.timestamp - updated <= 15 minutes);
        return (cents(name, months_) * 1e24 - 1) / uint256(price) + 1;
    }

    // A changed price or lease requires a new review. No automatic renewal.
    function purchase(string calldata name, uint8 months_, uint256 previousExpiry,
        uint256 cost, uint256 deadline, address asset, string calldata tag) external {
        Lease storage l = leases[name];
        require(block.timestamp <= deadline && previousExpiry == l.expiry && cost == quote(name, months_));
        if (l.expiry <= block.timestamp) {
            l.owner = msg.sender;
            l.generation++;
            l.expiry = block.timestamp;
        } else require(l.owner == msg.sender);
        l.expiry += uint256(months_) * 365 days / 12;
        _link(name, asset, tag);
        uint256 beforeBalance = token.balanceOf(treasury);
        require(token.transferFrom(msg.sender, treasury, cost));
        require(token.balanceOf(treasury) == beforeBalance + cost);
        emit Leased(name, msg.sender, l.expiry, cost);
    }

    function link(string calldata name, address asset, string calldata tag) external {
        Lease storage l = leases[name];
        require(l.owner == msg.sender && l.expiry > block.timestamp);
        _link(name, asset, tag);
    }

    function _link(string calldata name, address asset, string calldata tag) private {
        require(bytes(tag).length == 1676);
        tags[keccak256(abi.encode(name, leases[name].generation, asset))] = tag;
        emit Linked(name, asset);
    }

    function resolve(string calldata name, address asset) external view returns (address, string memory) {
        Lease storage l = leases[name];
        require(l.expiry > block.timestamp);
        string memory tag = tags[keccak256(abi.encode(name, l.generation, asset))];
        require(bytes(tag).length != 0);
        return (l.owner, tag);
    }
}
