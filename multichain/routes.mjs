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
