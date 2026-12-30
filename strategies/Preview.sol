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
        basket.open(a,block.timestamp+60,bps,3);
        require(usdc.balanceOf(address(basket))<=a[0]+a[1]+a[2],"funding mismatch");
    }
    function credit(Token usdc,uint256 n) external {require(msg.sender==address(basket) && usdc.transfer(msg.sender,n));}
    function close() external {
        require(msg.sender==address(basket));
        basket.exit(true,true);
    }
}

contract Preview is Basket {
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
