// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
import "./BasketPricing.sol";

// The pricing contract is read-only and pinned by the factory at construction.
contract Basket is Assets {
    BasketPricing internal pricing;
    address public owner;
    address public keeper;
    uint128 public liquidity;
    uint256[3] public target;
    uint256 public expiry;
    uint256 public nextRun;
    uint256 public remaining;
    uint256 public threshold;
    bool private busy;
    address private callback;
    uint256 private limit0;
    uint256 private limit1;
    event Allocated(uint256 lending,uint256 staking,uint256 lp,uint128 units);
    event Rebalanced(uint256 assets,uint256 runsLeft);
    event ExitRequested(bool lp,bool lending);
    event Paused();
    event Paid(address indexed token,uint256 amount);
    event Policy(uint256 thresholdBps,uint256 runs,uint256 expires);
    modifier lock(){require(!busy);busy=true;_;busy=false;}
    modifier onlyOwner(){require(msg.sender==owner,"owner");_;}
    constructor(address beneficiary,BasketPricing source){pricing=source;require(beneficiary!=address(0));owner=beneficiary;}


    function open(uint256[3] calldata amounts,uint256 deadline,uint256 driftBps,uint256 runs,uint256[3] calldata minimum,address operator) external onlyOwner lock returns(uint256[3] memory outputs) {
        require(block.chainid==999 && block.timestamp<=deadline && deadline<=block.timestamp+300,"quote");
        require(sum()==0);
        require(runs==0 || operator!=address(0));keeper=operator;
        uint256 total=amounts[0]+amounts[1]+amounts[2];
        require(total>0 && total<=MAX,"fund");
        for(uint256 i;i<3;i++)require((amounts[i]==0)==(minimum[i]==0),"minimum");
        uint256 prior=U.balanceOf(address(this));
        require(U.transferFrom(owner,address(this),total) && U.balanceOf(address(this))==prior+total,"fund");
        (uint256 previousShares,,)=B.position(ID,address(this));
        uint256 previousK=K.balanceOf(address(this));
        _start(amounts,driftBps,runs);
        (uint256 shares,,)=B.position(ID,address(this));
        require(shares>=previousShares+minimum[0] && K.balanceOf(address(this))>=previousK+minimum[1] && liquidity>=minimum[2],"entry floor");
        outputs=[shares-previousShares,K.balanceOf(address(this))-previousK,uint256(liquidity)];
        emit Policy(threshold,remaining,expiry);
    }
    function _start(uint256[3] memory a,uint256 bps,uint256 runs) internal {
        require(bps>=100 && bps<=2000 && runs<=6);
        target=a; threshold=bps; remaining=runs;
        expiry=block.timestamp+7 days; nextRun=block.timestamp+1 days;
        uint256 total=sum();
        require(total>0 && total<=MAX);
        _allocate(a);
        require(nav()*100>=total*99);
    }
    function sum() public view returns(uint256){return target[0]+target[1]+target[2];}
    function pause() external onlyOwner lock {remaining=0;emit Paused();}
    function _price(Pool pool) internal view returns(uint256){return pricing.price(pool);}
    function _pay(uint256 x,uint256 y) private {
        require(busy && msg.sender==callback && x<=limit0 && y<=limit1,"callback");
        callback=address(0);
        if(x!=0)require(W.transfer(msg.sender,x));
        if(y!=0)require((msg.sender==address(P)?U:K).transfer(msg.sender,y));
    }
    function hyperswapV3MintCallback(uint256 x,uint256 y,bytes calldata) external {_pay(x,y);}
    function hyperswapV3SwapCallback(int256 x,int256 y,bytes calldata) external {
        _pay(x>0?uint256(x):0,y>0?uint256(y):0);
    }
    function _swap(Pool pool,bool forward,uint256 n) internal returns(uint256){
        if(n==0)return 0;
        require(n<=uint256(type(int256).max));
        (uint160 boundary,uint256 minimum)=pricing.swapTerms(pool,forward,n);
        Token dest=forward?(address(pool)==address(P)?U:K):W;
        uint256 prior=dest.balanceOf(address(this));
        callback=address(pool);limit0=forward?n:0;limit1=forward?0:n;
        (int256 x,int256 y)=pool.swap(address(this),forward,int256(n),boundary,"");
        require((forward?x:y)==int256(n) && callback==address(0));
        require((forward?y:x)<0);
        uint256 out=uint256(-(forward?y:x));
        require(dest.balanceOf(address(this))==prior+out);
        require(out>0 && out*1000>=minimum);
        return out;
    }
    function _allocate(uint256[3] memory a) private {
        if(a[0]>0){
            Market memory m=pricing.marketParams();
            require(U.approve(address(B),a[0]));
            (,uint256 shares)=B.supply(m,a[0],0,address(this),"");
            require(shares>0 && U.approve(address(B),0));
        }
        if(a[1]>0){
            uint256 n=_swap(P,false,a[1]);
            uint256 beforeK=K.balanceOf(address(this));
            _swap(R,true,n);
            require(K.balanceOf(address(this))>beforeK);
        }
        if(a[2]>0){
            uint256 half=a[2]/2;
            uint256 w=_swap(P,false,half);
            uint128 l=pricing.units(w,a[2]-half);
            callback=address(P);limit0=w;limit1=a[2]-half;
            (uint256 x,uint256 y)=P.mint(address(this),-T,T,uint128(l),"");
            require(callback==address(0) && x*100>=w*98 && y*100>=half*98);
            liquidity=uint128(l);
        }
        emit Allocated(a[0],a[1],a[2],liquidity);
    }
    function values() public view returns(uint256[4] memory){return pricing.values(address(this),liquidity);}
    function nav() public view returns(uint256){uint256[4] memory v=values();return v[0]+v[1]+v[2]+v[3];}
    function due() public view returns(bool){
        if(remaining==0 || block.timestamp>=expiry || block.timestamp<nextRun)return false;
        return _drifted();
    }
    function _drifted() private view returns(bool){return pricing.drifted(values(),target,threshold);}
    function _remove() private {
        if(liquidity>0){
            (uint256 x,uint256 y)=P.burn(-T,T,liquidity);
            (uint128 gotX,uint128 gotY)=P.collect(address(this),-T,T,type(uint128).max,type(uint128).max);
            require(gotX>=x && gotY>=y);
            liquidity=0;
        }
    }
    function _withdraw() private {
        (uint256 shares,,)=B.position(ID,address(this));
        if(shares>0)B.withdraw(pricing.marketParams(),0,shares,address(this),address(this));
    }
    // A keeper can trigger only the stored policy. No destination or trade data is supplied.
    function rebalance() external lock {
        require(due(),"not due");
        require(msg.sender==keeper || msg.sender==owner,"operator");
        uint256 beforeValue=nav();
        remaining--;nextRun=block.timestamp+1 days;
        _remove();_withdraw();
        if(values()[1]>0)_swap(R,false,K.balanceOf(address(this)));
        uint256 wrapped=W.balanceOf(address(this));
        if(wrapped>0 && wrapped*_price(P)/Q*_price(P)/Q>0)_swap(P,true,wrapped);
        uint256 total=U.balanceOf(address(this));require(total>0 && total<=MAX);
        uint256[3] memory a;
        for(uint256 i;i<3;i++){
            a[i]=total*target[i]/sum();
            require(target[i]==0 || a[i]>0);
        }
        _allocate(a);
        require(nav()*100>=beforeValue*99);
        require(!_drifted());
        emit Rebalanced(total,remaining);
    }
    // Exit each leg separately so unavailable credit cannot trap the other assets.
    function exit(bool lp,bool lending) external onlyOwner lock {
        remaining=0;
        if(lp)_remove();
        if(lending)_withdraw();
        Token[3] memory coins=[U,W,K];
        for(uint256 i;i<3;i++){
            uint256 balance=coins[i].balanceOf(address(this));
            if(balance>0)require(coins[i].transfer(owner,balance));
        }
        emit ExitRequested(lp,lending);
    }
    // These paths remain usable independently of pool observations and other token transfers.
    function withdrawCredit(uint256 assets) external onlyOwner lock {
        remaining=0;
        require(assets>0);
        (uint256 paid,)=B.withdraw(pricing.marketParams(),assets,0,address(this),owner);
        require(paid==assets);
        emit Paid(address(U),paid);
    }
    function removeLiquidity() external onlyOwner lock {
        remaining=0;
        _remove();
        emit ExitRequested(true,false);
    }
    function claim(Token coin) external onlyOwner lock {
        remaining=0;
        uint256 n=coin.balanceOf(address(this));
        require(n>0 && coin.transfer(owner,n));
        emit Paid(address(coin),n);
    }
}

// No admin, upgrades, custody or operator access. Each caller owns their own basket.
contract BasketFactory {
    bytes32 private constant PRICING_HASH=0xc8dc6e84133d865469213e6dc03de5743071c4a68aad58cfdedda043cfa2b8e7;
    BasketPricing public pricing;
    constructor(BasketPricing source){
        require(address(source).codehash==PRICING_HASH,"pricing");
        pricing=source;
    }
    mapping(address=>address[]) public baskets;
    function count(address who) external view returns(uint256){return baskets[who].length;}
    event Created(address indexed owner,address indexed basket);
    function create() external returns(address basket) {
        require(block.chainid==999);
        basket=address(new Basket(msg.sender,pricing));
        baskets[msg.sender].push(basket);
        emit Created(msg.sender,basket);
    }
}
