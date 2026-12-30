// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface Token {
    function transfer(address,uint256) external returns(bool);
    function transferFrom(address,address,uint256) external returns(bool);
    function approve(address,uint256) external returns(bool);
    function balanceOf(address) external view returns(uint256);
    function deposit() external payable;

}
interface Accountant { function kHYPEToHYPE(uint256) external view returns(uint256); }
interface Staking { function stakingAccountant() external view returns(address); }
interface PriceFeed {
    function decimals() external view returns(uint8);
    function latestRoundData() external view returns(uint80,int256,uint256,uint256,uint80);
}
interface Pool {
    function slot0() external view returns(uint160,int24,uint16,uint16,uint16,uint8,bool);
    function observe(uint32[] calldata) external view returns(int56[] memory,uint160[] memory);
    function swap(address,bool,int256,uint160,bytes calldata) external returns(int256,int256);
    function mint(address,int24,int24,uint128,bytes calldata) external returns(uint256,uint256);
    function burn(int24,int24,uint128) external returns(uint256,uint256);
    function collect(address,int24,int24,uint128,uint128) external returns(uint128,uint128);
}
struct Market {address loan; address collateral; address oracle; address irm; uint256 lltv;}
interface Blue {
    function idToMarketParams(bytes32) external view returns(Market memory);
    function supply(Market calldata,uint256,uint256,address,bytes calldata) external returns(uint256,uint256);
    function withdraw(Market calldata,uint256,uint256,address,address) external returns(uint256,uint256);
    function position(bytes32,address) external view returns(uint256,uint128,uint128);
    function market(bytes32) external view returns(uint128,uint128,uint128,uint128,uint128,uint128);
}


// A dedicated, single-owner basket. Only the three active legs enter this account.
// The cash reserve, payroll and buffer never leave the owner's wallet.
contract Basket {
    Token constant W=Token(0x5555555555555555555555555555555555555555);
    Token constant U=Token(0xb88339CB7199b77E23DB6E890353E22632Ba630f);
    Token constant K=Token(0xfD739d4e423301CE9385c1fb8850539D657C296D);

    Pool constant P=Pool(0xe712D505572b3f84C1B4deB99E1BeAb9dd0E23c9);
    Pool constant R=Pool(0x5Cbe810071DE393de35e574Fb2830E16dA794bab);
    Blue constant B=Blue(0x68e37dE8d93d3496ae143F2E900490f6280C57cD);
    bytes32 constant ID=0x96c47d3797394dd25e33f814216793a89d2e6edcc54d1dac3ab4c2b2d82a73b9;
    uint256 constant Q=1<<96;
    int24 constant T=887220;
    uint256 constant MAX=10000e6;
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
    modifier lock(){require(!busy,"busy");busy=true;_;busy=false;}
    modifier onlyOwner(){require(msg.sender==owner,"owner");_;}
    constructor(address beneficiary){require(beneficiary!=address(0),"beneficiary");owner=beneficiary;}


    function open(uint256[3] calldata amounts,uint256 deadline,uint256 driftBps,uint256 runs,uint256[3] calldata minimum,address operator) external onlyOwner lock returns(uint256[3] memory outputs) {
        require(block.chainid==999 && block.timestamp<=deadline && deadline<=block.timestamp+300,"quote");
        require(sum()==0,"already opened");
        require(runs==0 || operator!=address(0),"keeper");keeper=operator;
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
        require(bps>=100 && bps<=2000 && runs<=6,"bounds");
        target=a; threshold=bps; remaining=runs;
        expiry=block.timestamp+7 days; nextRun=block.timestamp+1 days;
        uint256 total=sum();
        require(total>0 && total<=MAX,"budget");
        _allocate(a);
        require(nav()*100>=total*99,"entry value");
    }
    function sum() public view returns(uint256){return target[0]+target[1]+target[2];}
    function pause() external onlyOwner lock {remaining=0;emit Paused();}
    // External USD references. All feed failures block risk-taking, never owner exits.
    function _usd(PriceFeed feed,uint256 maxAge) private view returns(uint256){
        (uint80 round,int256 price,,uint256 updated,uint80 answered)=feed.latestRoundData();
        require(feed.decimals()==8 && price>0 && updated!=0 && updated<=block.timestamp &&
            block.timestamp-updated<=maxAge && answered>=round,"invalid feed");
        return uint256(price);
    }
    function _checkReference(Pool pool,uint256 s) private view {
        // HyperCore HYPE perpetual index 159, szDecimals 2, price precision 4.
        (bool ok,bytes memory data)=address(0x0807).staticcall{gas:50000}(abi.encode(uint32(159)));
        require(ok && data.length==32,"oracle unavailable");
        uint256 hype=uint256(abi.decode(data,(uint64)))*10000;
        require(hype!=0,"oracle zero");
        uint256 spot;
        uint256 ref;
        if(address(pool)==address(P)){
            uint256 usdc=_usd(PriceFeed(0x4C89968338b75551243C99B452c84a01888282fD),24 hours);
            require(usdc>=99500000 && usdc<=100500000,"USDC peg");
            spot=1e18*s/Q*s/Q;
            ref=hype*1e6/usdc;
        } else {
            require(address(pool)==address(R),"unknown pool");
            // Verify the protocol exchange rate independently of the execution pool.
            address accountant=Staking(0x393D0B87Ed38fc779FD9611144aE649BA6082109).stakingAccountant();
            require(accountant==0x9209648Ec9D448EF57116B73A2f081835643dc7A,"accountant changed");
            uint256 rate=Accountant(accountant).kHYPEToHYPE(1e18);
            require(rate>0,"invalid rate");
            ref=1e36/rate;
            _checkSecondary(hype,ref,1e18*s/Q*s/Q);
            spot=1e18*s/Q*s/Q;

        }
        require(ref>0 && (spot>ref?spot-ref:ref-spot)*100<=ref,"oracle deviation");
    }
    function _checkSecondary(uint256 hype,uint256 ref,uint256 poolPrice) private view {
            PriceFeed feed=PriceFeed(0xF2448DC04B1d3f1767D6f7C03da8a3933bdDD697);
            (uint80 round,int256 price,,uint256 updated,uint80 answered)=feed.latestRoundData();
            require(round!=0 && feed.decimals()==8 && price>0 && updated!=0 && updated<=block.timestamp &&
                answered>=round && block.timestamp-updated<=6 hours,"invalid feed");
            // A stale USD price cannot price a swap. Short outages use the protocol
            // rate and a tighter pool bound. Longer outages stop new risk.
            if(block.timestamp-updated<=1 hours){
                uint256 usdRef=hype*1e18/uint256(price);
                require(usdRef>0 && (ref>usdRef?ref-usdRef:usdRef-ref)*100<=ref,"oracle deviation");

                require((poolPrice>usdRef?poolPrice-usdRef:usdRef-poolPrice)*100<=usdRef,"oracle deviation");
            }else{

                require((poolPrice>ref?poolPrice-ref:ref-poolPrice)*200<=ref,"rate deviation");
            }
    }
    function _price(Pool pool) internal view returns(uint256 s){
        (uint160 spot,int24 tick,,,,,bool unlocked)=pool.slot0();
        uint32[] memory times=new uint32[](2);times[0]=900;
        (int56[] memory obs,)=pool.observe(times);
        int256 delta=int256(obs[1])-int256(obs[0]);
        int256 mean=delta/900;
        if(delta<0 && delta%900!=0)mean--;
        int256 d=int256(tick)-mean;
        require(unlocked && d>=-100 && d<=100 && spot>0,"price outside TWAP");
        _checkReference(pool,spot);
        return spot;
    }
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
        require(n<=uint256(type(int256).max),"size");
        uint256 s=_price(pool);
        Token dest=forward?(address(pool)==address(P)?U:K):W;
        uint256 prior=dest.balanceOf(address(this));
        uint256 expected=forward?n*s/Q*s/Q:n*Q/s*Q/s;
        callback=address(pool);limit0=forward?n:0;limit1=forward?0:n;
        (int256 x,int256 y)=pool.swap(address(this),forward,int256(n),uint160(forward?s*995/1000:s*1005/1000),"");
        require((forward?x:y)==int256(n) && callback==address(0),"partial swap");
        require((forward?y:x)<0,"swap direction");
        uint256 out=uint256(-(forward?y:x));
        require(dest.balanceOf(address(this))==prior+out,"swap receipts");
        require(out>0 && out*1000>=expected*993,"slippage");
        return out;
    }
    function _allocate(uint256[3] memory a) private {
        if(a[0]>0){
            Market memory m=B.idToMarketParams(ID);
            require(keccak256(abi.encode(m))==ID && m.loan==address(U),"market");
            require(U.approve(address(B),a[0]));
            (,uint256 shares)=B.supply(m,a[0],0,address(this),"");
            require(shares>0 && U.approve(address(B),0),"supply");
        }
        if(a[1]>0){
            uint256 n=_swap(P,false,a[1]);
            uint256 beforeK=K.balanceOf(address(this));
            _swap(R,true,n);
            require(K.balanceOf(address(this))>beforeK,"no kHYPE");
        }
        if(a[2]>0){
            uint256 half=a[2]/2;
            uint256 w=_swap(P,false,half);
            uint256 s=_price(P);
            uint256 l=w*s/Q;
            uint256 other=(a[2]-half)*Q/s;
            if(other<l)l=other;
            require(l>0 && l<=uint256(uint128(type(int128).max)),"LP size");
            callback=address(P);limit0=w;limit1=a[2]-half;
            (uint256 x,uint256 y)=P.mint(address(this),-T,T,uint128(l),"");
            require(callback==address(0) && x*100>=w*98 && y*100>=half*98,"LP amounts");
            liquidity=uint128(l);
        }
        emit Allocated(a[0],a[1],a[2],liquidity);
    }
    function values() public view returns(uint256[4] memory v){
        (uint256 shares,,)=B.position(ID,address(this));
        if(shares>0){
            (uint256 assets,uint256 supplyShares,,,,)=B.market(ID);
            v[0]=shares*(assets+1)/(supplyShares+1e6);
        }
        uint256 receipt=K.balanceOf(address(this));
        uint256 wrapped=W.balanceOf(address(this));
        if(receipt+liquidity+wrapped!=0){
            uint256 p=_price(P);
            if(receipt!=0){
                uint256 k=_price(R);
                v[1]=receipt*Q/k*Q/k*p/Q*p/Q;
            }
            // Full-range principal at spot, rounded down. Fees collected on exit.
            v[2]=uint256(liquidity)*2*p/Q;
            v[3]=wrapped*p/Q*p/Q;
        }
        v[3]+=U.balanceOf(address(this));
    }
    function nav() public view returns(uint256){uint256[4] memory v=values();return v[0]+v[1]+v[2]+v[3];}
    function due() public view returns(bool){
        if(remaining==0 || block.timestamp>=expiry || block.timestamp<nextRun)return false;
        return _drifted();
    }
    function _drifted() private view returns(bool){
        uint256[4] memory v=values();uint256 total=v[0]+v[1]+v[2]+v[3];uint256 base=sum();
        if(total==0 || total>MAX)return false;
        for(uint256 i;i<3;i++){
            uint256 x=v[i]*base;uint256 y=total*target[i];
            if((x>y?x-y:y-x)*10000>=threshold*base*total)return true;
        }
        return false;
    }
    function _remove() private {
        if(liquidity>0){
            (uint256 x,uint256 y)=P.burn(-T,T,liquidity);
            (uint128 gotX,uint128 gotY)=P.collect(address(this),-T,T,type(uint128).max,type(uint128).max);
            require(gotX>=x && gotY>=y,"LP collection");
            liquidity=0;
        }
    }
    function _withdraw() private {
        (uint256 shares,,)=B.position(ID,address(this));
        if(shares>0)B.withdraw(B.idToMarketParams(ID),0,shares,address(this),address(this));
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
        uint256 total=U.balanceOf(address(this));require(total>0 && total<=MAX,"limit");
        uint256[3] memory a;
        for(uint256 i;i<3;i++){
            a[i]=total*target[i]/sum();
            require(target[i]==0 || a[i]>0,"dust");
        }
        _allocate(a);
        require(nav()*100>=beforeValue*99,"rebalance value");
        require(!_drifted(),"still outside target");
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
        require(assets>0,"amount");
        (uint256 paid,)=B.withdraw(B.idToMarketParams(ID),assets,0,address(this),owner);
        require(paid==assets,"credit");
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
        require(n>0 && coin.transfer(owner,n),"payment");
        emit Paid(address(coin),n);
    }
}

// No admin, upgrades, custody or operator access. Each caller owns their own basket.
contract BasketFactory {
    mapping(address=>address[]) public baskets;
    function count(address who) external view returns(uint256){return baskets[who].length;}
    event Created(address indexed owner,address indexed basket);
    function create() external returns(address basket) {
        require(block.chainid==999,"chain");
        basket=address(new Basket(msg.sender));
        baskets[msg.sender].push(basket);
        emit Created(msg.sender,basket);
    }
}
