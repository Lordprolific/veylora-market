// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;
import "./Basket.sol";

// Test owner for an ephemeral eth_call, never a user wallet.
contract TestOwner {
    Basket immutable basket;
    constructor() { basket=Basket(msg.sender); }
    function enter(Token usdc,uint256[3] calldata a,uint256 bps) external {
        require(msg.sender==address(basket));
        require(usdc.approve(address(basket),a[0]+a[1]+a[2]));
        uint256[3] memory floors;
        for(uint256 i;i<3;i++)if(a[i]!=0)floors[i]=1;
        basket.open(a,block.timestamp+60,bps,3,floors,address(basket));
        require(usdc.balanceOf(address(basket))<=a[0]+a[1]+a[2],"funding mismatch");
    }
    function credit(Token usdc,uint256 n) external {require(msg.sender==address(basket) && usdc.transfer(msg.sender,n));}
    function close() external {
        require(msg.sender==address(basket));
        basket.exit(true,true);
    }
}

contract Preview is Basket {
    constructor() Basket(msg.sender,BasketPricing(address(0))) {}
    function testFactory(BasketFactory f) external returns(bool){
        require(owner==address(0));
        owner=address(this);
        Basket basket=Basket(f.create());
        require(basket.owner()==address(this),"factory");
        _seed(900e6);
        require(U.approve(address(basket),900e6));
        uint256[3] memory a=[uint256(400e6),300e6,200e6];
        uint256[3] memory floors=[uint256(1),1,type(uint128).max];
        try basket.open(a,block.timestamp+60,500,3,floors,address(this)) { revert("bad floor"); }
        catch Error(string memory why) {require(keccak256(bytes(why))==keccak256("entry floor"),"wrong failure");}
        require(U.balanceOf(address(this))==900e6 && basket.sum()==0 && basket.liquidity()==0,"rollback");
        floors[2]=1;
        basket.open(a,block.timestamp+60,500,3,floors,address(this));
        require(basket.liquidity()>0 && basket.remaining()==3,"entry");
        basket.withdrawCredit(100e6);
        require(U.balanceOf(address(this))==100e6 && basket.remaining()==0,"credit");
        basket.removeLiquidity();
        require(basket.liquidity()==0,"remove");
        basket.claim(W);basket.claim(K);basket.claim(U);
        basket.exit(false,true);
        (uint256 left,,)=B.position(ID,address(basket));
        require(left==0 && U.balanceOf(address(basket))==0 && U.balanceOf(address(this))>490e6 && W.balanceOf(address(this))>0 && K.balanceOf(address(this))>0,"exit");
        return true;
    }
    // Constructor sets owner in any actual deployment. Only state overrides start at zero.
    function demo(uint256[3] calldata amounts,uint256 bps,uint256 topup) external returns(
        uint256[4] memory initial,uint256[4] memory finalValues,uint256 shares,uint256 receipt,uint256 units,bool moved
    ){
        require(owner==address(0),"simulation only");
        TestOwner actor=new TestOwner();
        owner=address(actor);
        uint256 budget=amounts[0]+amounts[1]+amounts[2];
        require(budget>0 && budget+topup<=MAX,"budget");
        _seed(budget+topup);
        require(U.transfer(owner,budget));
        if(topup>0)require(U.transfer(address(actor),topup));
        actor.enter(U,amounts,bps);
        require(!due(),"cooldown");
        initial=values();
        if(topup>0){
            // Simulate an independent inflow and the next eligible keeper check.
            actor.credit(U,topup);
            nextRun=0;
            if(due()){this.rebalance();moved=true;}
        }
        finalValues=values();
        (shares,,)=B.position(ID,address(this));
        receipt=K.balanceOf(address(this));
        units=liquidity;
        require(!moved || remaining==2 && !due(),"repeat");
        actor.close();
        require(liquidity==0 && remaining==0 && K.balanceOf(address(this))==0,"exit");
        (uint256 left,,)=B.position(ID,address(this));
        require(left==0 && W.balanceOf(address(this))==0 && U.balanceOf(address(this))==0,"residual");
    }
    function _seed(uint256 total) private lock {
        // Temporary native balance funds only the test, outside basket accounting.
        uint256 p=_price(P);
        uint256 n=total*Q/p*Q/p*101/100;
        W.deposit{value:n}();
        _swap(P,true,n);
        uint256 surplus=U.balanceOf(address(this))-total;
        if(surplus>0)require(U.transfer(msg.sender,surplus));
    }
}
