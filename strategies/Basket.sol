// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface Token {
    function transfer(address,uint256) external returns(bool);
    function transferFrom(address,address,uint256) external returns(bool);
    function approve(address,uint256) external returns(bool);
    function balanceOf(address) external view returns(uint256);
    function deposit() external payable;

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
    event Closed();
    modifier lock(){require(!busy,"busy");busy=true;_;busy=false;}
    modifier onlyOwner(){require(msg.sender==owner,"owner");_;}
    constructor(){owner=msg.sender;}


    function open(uint256[3] calldata amounts,uint256 deadline,uint256 driftBps,uint256 runs) external onlyOwner lock {
        require(block.chainid==999 && block.timestamp<=deadline && deadline<=block.timestamp+300,"quote");
        require(sum()==0,"already opened");
        uint256 total=amounts[0]+amounts[1]+amounts[2];
        require(total>0 && total<=MAX && U.transferFrom(owner,address(this),total),"fund");
        _start(amounts,driftBps,runs);
    }
    function _start(uint256[3] memory a,uint256 bps,uint256 runs) internal {
        require(bps>=100 && bps<=2000 && runs<=7,"bounds");
        target=a; threshold=bps; remaining=runs;
        expiry=block.timestamp+7 days; nextRun=block.timestamp+1 days;
        uint256 total=sum();
        require(total>0 && total<=MAX,"budget");
        _allocate(a);
        require(nav()*100>=total*99,"entry value");
    }
    function sum() public view returns(uint256){return target[0]+target[1]+target[2];}
    function pause() external onlyOwner lock {remaining=0;}
    function _price(Pool pool) internal view returns(uint256 s){
        (uint160 spot,int24 tick,,,,,bool unlocked)=pool.slot0();
        uint32[] memory times=new uint32[](2);times[0]=900;
        (int56[] memory obs,)=pool.observe(times);
        int256 d=int256(tick)-(obs[1]-obs[0])/900;
        require(unlocked && d>=-100 && d<=100 && spot>0,"price outside TWAP");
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
        uint256 s=_price(pool);
        uint256 expected=forward?n*s/Q*s/Q:n*Q/s*Q/s;
        callback=address(pool);limit0=forward?n:0;limit1=forward?0:n;
        (int256 x,int256 y)=pool.swap(address(this),forward,int256(n),uint160(forward?s*995/1000:s*1005/1000),"");
        require((forward?x:y)==int256(n) && callback==address(0),"partial swap");
        uint256 out=uint256(-(forward?y:x));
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
            require(l>0 && l<=type(uint128).max,"LP size");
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
            P.burn(-T,T,liquidity);
            P.collect(address(this),-T,T,type(uint128).max,type(uint128).max);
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
        uint256 beforeValue=nav();
        remaining--;nextRun=block.timestamp+1 days;
        _remove();_withdraw();
        _swap(R,false,K.balanceOf(address(this)));
        _swap(P,true,W.balanceOf(address(this)));
        uint256 total=U.balanceOf(address(this));require(total<=MAX,"limit");
        uint256[3] memory a;
        for(uint256 i;i<3;i++)a[i]=total*target[i]/sum();
        _allocate(a);
        require(nav()*100>=beforeValue*99,"rebalance value");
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
        emit Closed();
    }
}
