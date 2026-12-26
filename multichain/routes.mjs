// Only add networks after checking both destination contracts with live quotes.
export const origins = [
  [56,'BNB Chain'], [1151111081099710,'Solana'], [1,'Ethereum'], [8453,'Base'],
  [42161,'Arbitrum'], [10,'OP Mainnet'], [43114,'Avalanche'], [999,'HyperEVM'],
  [143,'Monad'], [130,'Unichain'], [146,'Sonic'], [324,'ZKsync'], [5000,'Mantle'],
  [534352,'Scroll'], [59144,'Linea'], [80094,'Berachain'], [9745,'Plasma'],
]
export const elysium = 99901
export const hype = '0x0000000000000000000000000000000000000000'
export const usdc = '0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65'
export function vaultDestination(route) {
  if (!origins.some(([id])=>id === route?.fromChainId) ||
      route.toChainId !== elysium || route.toToken?.chainId !== elysium) return null
  const token = route.toToken.address?.toLowerCase()
  if (token === hype && route.toToken.decimals === 18) return '/vault#vault-deposit'
  if (token === usdc && route.toToken.decimals === 6) return '/usdc/vault#vault-deposit'
  return null
}
export const config = {
  buildUrl:false,
  fromChain:56, fromToken:hype, toChain:elysium, toToken:hype,
  chains:{from:{allow:origins.map(([id])=>id)},to:{allow:[elysium]}},
  tokens:{to:{allow:[hype,usdc].map(address=>({chainId:elysium,address}))}},
  hiddenUI:{reverseTokensButton:true,appearance:true},
  storageScopeKey:'veylora.public-bridge.v1',
}

// Deliberately separate from inbound Vault routes. Never inject a recipient or amount.
export function positionBridge(direction){
  if(direction!=='out'&&direction!=='back')return null
  const out=direction==='out'
  const fromChain=out?elysium:999,toChain=out?999:elysium
  const assets=chainId=>[hype,chainId===elysium?usdc:'0xb88339cb7199b77e23db6e890353e22632ba630f'].map(address=>({chainId,address}))
  return {...config,fromChain,toChain,chains:{from:{allow:[fromChain]},to:{allow:[toChain]}},
    tokens:{from:{allow:assets(fromChain)},to:{allow:assets(toChain)}},storageScopeKey:'veylora.position.'+direction}
}
