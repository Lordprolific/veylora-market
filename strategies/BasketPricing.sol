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


abstract contract Assets {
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
}

// Stateless. No token approvals, transfers, storage writes or administrator.
contract BasketPricing is Assets {
    function marketParams() external view returns(Market memory m){
        m=B.idToMarketParams(ID);
        require(keccak256(abi.encode(m))==ID && m.loan==address(U));
    }
    function swapTerms(Pool pool,bool forward,uint256 n) external view returns(uint160 boundary,uint256 minimum){
        uint256 s=price(pool);
        uint256 expected=forward?n*s/Q*s/Q:n*Q/s*Q/s;
        minimum=expected*993;
        boundary=uint160(forward?s*995/1000:s*1005/1000);
    }
    function units(uint256 w,uint256 cash) external view returns(uint128){
        uint256 s=price(P);
        uint256 l=w*s/Q;
        uint256 other=cash*Q/s;
        if(other<l)l=other;
        require(l>0 && l<=uint256(uint128(type(int128).max)));
        return uint128(l);
    }
    function drifted(uint256[4] calldata v,uint256[3] calldata target,uint256 threshold) external pure returns(bool){
        uint256 total=v[0]+v[1]+v[2]+v[3];uint256 base=target[0]+target[1]+target[2];
        if(total==0 || total>MAX)return false;
        for(uint256 i;i<3;i++){
            uint256 x=v[i]*base;uint256 y=total*target[i];
            if((x>y?x-y:y-x)*10000>=threshold*base*total)return true;
        }
        return false;
    }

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
        require(ok && data.length==32);
        uint256 hype=uint256(abi.decode(data,(uint64)))*10000;
        require(hype!=0);
        uint256 spot;
        uint256 ref;
        if(address(pool)==address(P)){
            uint256 usdc=_usd(PriceFeed(0x4C89968338b75551243C99B452c84a01888282fD),24 hours);
            require(usdc>=99500000 && usdc<=100500000,"USDC peg");
            spot=1e18*s/Q*s/Q;
            ref=hype*1e6/usdc;
        } else {
            require(address(pool)==address(R));
            // Verify the protocol exchange rate independently of the execution pool.
            address accountant=Staking(0x393D0B87Ed38fc779FD9611144aE649BA6082109).stakingAccountant();
            require(accountant==0x9209648Ec9D448EF57116B73A2f081835643dc7A);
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

                require((poolPrice>ref?poolPrice-ref:ref-poolPrice)*200<=ref);
            }
    }
    function price(Pool pool) public view returns(uint256 s){
        (uint160 spot,int24 tick,,,,,bool unlocked)=pool.slot0();
        uint32[] memory times=new uint32[](2);times[0]=900;
        (int56[] memory obs,)=pool.observe(times);
        int256 delta=int256(obs[1])-int256(obs[0]);
        int256 mean=delta/900;
        if(delta<0 && delta%900!=0)mean--;
        int256 d=int256(tick)-mean;
        require(unlocked && d>=-100 && d<=100 && spot>0);
        _checkReference(pool,spot);
        return spot;
    }
    function values(address position,uint128 liquidity) external view returns(uint256[4] memory v){
        (uint256 shares,,)=B.position(ID,position);
        if(shares>0){
            (uint256 assets,uint256 supplyShares,,,,)=B.market(ID);
            v[0]=shares*(assets+1)/(supplyShares+1e6);
        }
        uint256 receipt=K.balanceOf(position);
        uint256 wrapped=W.balanceOf(position);
        if(receipt+liquidity+wrapped!=0){
            uint256 p=price(P);
            if(receipt!=0){
                uint256 k=price(R);
                v[1]=receipt*Q/k*Q/k*p/Q*p/Q;
            }
            // Full-range principal at spot, rounded down. Fees collected on exit.
            v[2]=uint256(liquidity)*2*p/Q;
            v[3]=wrapped*p/Q*p/Q;
        }
        v[3]+=U.balanceOf(position);
    }
}

