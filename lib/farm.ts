// Farm plans, generated programmatically for every ranked protocol: one of
// twenty-six playbook families chosen by the protocol's own category, a
// working chain chosen from its own chain list, a capital tier aligned with
// the dashboard calculator ($10,000 pro-rata), a chain- and complexity-aware
// fee & time model, and a holding window from its age. Six steps each,
// every step carrying an exact cost and time in the board gate's 20..600
// character range.

import type { SnapshotProtocol } from './screening.ts';

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The playbook families the snapshot's categories are worked under. */
export type Playbook =
  | 'lending'
  | 'credit'
  | 'collateral'
  | 'cdp'
  | 'dex'
  | 'subnet'
  | 'derivatives'
  | 'curator'
  | 'index'
  | 'yield'
  | 'basis'
  | 'rwa'
  | 'staking'
  | 'btc'
  | 'stablecoin'
  | 'chain'
  | 'network'
  | 'prediction'
  | 'payments'
  | 'paynetwork'
  | 'insurance'
  | 'otc'
  | 'cedfi'
  | 'governance'
  | 'privacy'
  | 'generic';

const CATEGORY_PLAYBOOK: Record<string, Playbook> = {
  Lending: 'lending',
  'Uncollateralized Lending': 'credit',
  'Collateral Markets': 'collateral',
  CDP: 'cdp',
  'CDP Manager': 'cdp',
  Dexs: 'dex',
  'Liquidity Manager': 'dex',
  Derivatives: 'derivatives',
  'Interest Rate Derivatives': 'derivatives',
  'Risk Curators': 'curator',
  'Onchain Capital Allocator': 'curator',
  Indexes: 'index',
  Yield: 'yield',
  'Yield Aggregator': 'yield',
  Farm: 'yield',
  'Basis Trading': 'basis',
  'Leveraged Farming': 'basis',
  RWA: 'rwa',
  'Staking Pool': 'staking',
  Restaking: 'staking',
  'Anchor BTC': 'btc',
  'Decentralized BTC': 'btc',
  'Stablecoin Wrapper': 'stablecoin',
  'Dual-Token Stablecoin': 'stablecoin',
  Chain: 'network',
  'Cross Chain Bridge': 'chain',
  Privacy: 'privacy',
  'Prediction Market': 'prediction',
  Payments: 'payments',
  'Crypto Card Issuer': 'payments',
  Insurance: 'insurance',
  'OTC Marketplace': 'otc',
  CeDeFi: 'cedfi',
  'Governance Incentives': 'governance',
};

/** Which playbook a category follows: the exact table first, keyword rules as the fallback. */
export function playbookFor(category: string | null): Playbook {
  if (category !== null && category in CATEGORY_PLAYBOOK) return CATEGORY_PLAYBOOK[category]!;
  const c = (category ?? '').toLowerCase();
  if (c.includes('collateral')) return 'collateral';
  if (c.includes('lend')) return 'lending';
  if (c.includes('cdp')) return 'cdp';
  if (c.includes('dex') || c.includes('swap') || c.includes('liquidity')) return 'dex';
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options') || c.includes('futures')) return 'derivatives';
  if (c.includes('bridge')) return 'chain';
  if (c.includes('privacy')) return 'privacy';
  if (c.includes('chain')) return 'network';
  if (c.includes('staking') || c.includes('restak')) return 'staking';
  if (c.includes('rwa') || c.includes('tokenized')) return 'rwa';
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault') || c.includes('portfolio')) return 'curator';
  if (c.includes('index')) return 'index';
  if (c.includes('basis') || c.includes('leverag')) return 'basis';
  if (c.includes('yield') || c.includes('farm')) return 'yield';
  if (c.includes('stablecoin') || c.includes('money')) return 'stablecoin';
  if (c.includes('payment') || c.includes('card') || c.includes('bank') || c.includes('onramp') || c.includes('offramp')) return 'payments';
  if (c.includes('prediction') || c.includes('gaming') || c.includes('nft') || c.includes('social')) return 'prediction';
  if (c.includes('insurance')) return 'insurance';
  return 'generic';
}

const ULTRA_LOW_CHAINS: ReadonlySet<string> = new Set([
  'Solana', 'Sui', 'Aptos', 'Sei', 'Near', 'Hyperliquid L1', 'Stellar', 'Ripple', 'Ronin', 'Proton', 'TON', 'Algorand',
]);

const L2_CHAINS: ReadonlySet<string> = new Set([
  'Base', 'Arbitrum', 'Optimism', 'Scroll', 'Linea', 'zkSync Era', 'Mantle', 'Blast', 'Mode', 'Taiko',
  'Sonic', 'Ink', 'Unichain', 'Abstract', 'Arc', 'Monad', 'Berachain', 'Plasma', 'Fraxtal', 'World Chain',
  'Zora', 'Arbitrum Nova', 'Metis',
]);

const MID_FEE_CHAINS: ReadonlySet<string> = new Set([
  'BNB Chain', 'BSC', 'Binance', 'Avalanche', 'Polygon', 'Tron', 'Flare', 'Bittensor', 'Provenance',
  'Fantom', 'Cronos', 'Celo', 'Moonbeam', 'Gnosis',
]);

const LOW_FEE_CHAINS: ReadonlySet<string> = new Set([
  ...ULTRA_LOW_CHAINS,
  ...L2_CHAINS,
  ...MID_FEE_CHAINS,
]);

const NON_EVM_WALLET_CHAINS: ReadonlySet<string> = new Set([
  'Bitcoin', 'Lightning Network', 'Bittensor', 'Stellar', 'Ripple',
]);

const COMPLEX_PLAYBOOKS: ReadonlySet<Playbook> = new Set([
  'dex', 'lending', 'cdp', 'derivatives', 'chain', 'basis',
]);

const SIMPLE_PLAYBOOKS: ReadonlySet<Playbook> = new Set([
  'curator', 'rwa', 'stablecoin', 'staking', 'cedfi', 'privacy',
]);

const SELF_CUSTODY_NETWORK_CHAINS: ReadonlySet<string> = new Set(['Bitcoin', 'Lightning Network']);
const SUBNET_STAKING_CHAINS: ReadonlySet<string> = new Set(['Bittensor']);

const NATIVE_WORKING_ASSET: ReadonlyMap<string, string> = new Map([
  ['Bitcoin', 'BTC'],
  ['Lightning Network', 'BTC'],
  ['Mezo', 'BTC'],
  ['BSquared', 'BTC'],
  ['Bittensor', 'TAO'],
  ['Ripple', 'XRP'],
  ['Flare', 'FLR'],
]);

const NATIVE_ASSET: ReadonlyMap<string, string> = new Map([
  ['Ethereum', 'ETH'],
  ['Base', 'ETH'],
  ['Arbitrum', 'ETH'],
  ['Optimism', 'ETH'],
  ['Solana', 'SOL'],
  ['Algorand', 'ALGO'],
  ['Tron', 'TRX'],
  ['Stellar', 'XLM'],
  ['Avalanche', 'AVAX'],
  ['Polygon', 'POL'],
  ['BNB Chain', 'BNB'],
  ['BSC', 'BNB'],
]);

function assetFor(chain: string): string {
  return NATIVE_WORKING_ASSET.get(chain) ?? 'USDC';
}

function walletFor(chain: string): string {
  if (chain === 'Bitcoin' || chain === 'Lightning Network') return 'a fresh Bitcoin wallet';
  if (chain === 'Solana') return 'a fresh Solana wallet';
  if (chain === 'Stellar') return 'a fresh Stellar account';
  if (chain === 'Ripple') return 'a fresh XRP Ledger account';
  return 'a fresh wallet';
}

/** Chain- and playbook-complexity-aware network fees in USD, identical across steps and farmEconomics. */
function numericFeesFor(chain: string, book: Playbook): { setup_usd: number; weekly_usd: number } {
  let setupBase = 1.5;
  let weeklyBase = 0.5;
  if (chain === 'Ethereum') {
    setupBase = 18.0;
    weeklyBase = 6.0;
  } else if (chain === 'Bitcoin' || chain === 'Lightning Network') {
    setupBase = 4.0;
    weeklyBase = 2.0;
  } else if (ULTRA_LOW_CHAINS.has(chain)) {
    setupBase = 0.4;
    weeklyBase = 0.15;
  } else if (L2_CHAINS.has(chain)) {
    setupBase = 1.2;
    weeklyBase = 0.35;
  } else if (MID_FEE_CHAINS.has(chain)) {
    setupBase = 2.5;
    weeklyBase = 0.75;
  }
  const mult = COMPLEX_PLAYBOOKS.has(book) ? 1.5 : SIMPLE_PLAYBOOKS.has(book) ? 1.0 : 1.2;
  return {
    setup_usd: Math.round(setupBase * mult * 100) / 100,
    weekly_usd: book === 'privacy' ? 0 : Math.round(weeklyBase * mult * 100) / 100,
  };
}

/** Snapshot-derived setup & weekly effort in exact minutes based on playbook complexity and chain profile. */
function effortFor(book: Playbook, chainsCount: number, chain: string): {
  step1Min: number;
  step2Min: number;
  weeklyMin: number;
  setupHours: number;
  weeklyHours: number;
} {
  const step1Min = chainsCount > 3 || NON_EVM_WALLET_CHAINS.has(chain) ? 15 : 10;
  let step2Min = 15;
  if (book === 'derivatives' || book === 'chain') step2Min = 30;
  else if (book === 'cdp' || book === 'basis' || book === 'prediction' || book === 'subnet') step2Min = 25;
  else if (
    book === 'dex' || book === 'lending' || book === 'yield' || book === 'btc' ||
    book === 'network' || book === 'credit' || book === 'collateral' || book === 'otc'
  ) {
    step2Min = 20;
  }
  let weeklyMin = 8;
  if (book === 'privacy') weeklyMin = 0;
  else if (book === 'derivatives') weeklyMin = 18;
  else if (book === 'cdp' || book === 'basis' || book === 'prediction' || book === 'chain') weeklyMin = 15;
  else if (book === 'dex' || book === 'lending' || book === 'credit' || book === 'collateral' || book === 'subnet' || book === 'otc') weeklyMin = 12;
  else if (book === 'curator' || book === 'rwa' || book === 'stablecoin' || book === 'cedfi' || book === 'btc' || book === 'insurance') weeklyMin = 6;

  const setupMin = step1Min + step2Min + 10; // includes step 5 (5m) + step 6 (5m)
  return {
    step1Min,
    step2Min,
    weeklyMin,
    setupHours: Math.round((setupMin / 60) * 1e4) / 1e4,
    weeklyHours: Math.round((weeklyMin / 60) * 1e4) / 1e4,
  };
}

function feesFor(chain: string, book: Playbook): { setup: string; weekly: string } {
  const f = numericFeesFor(chain, book);
  return {
    setup: `${fmtUsd(f.setup_usd)} on ${chain}`,
    weekly: book === 'privacy' ? '$0/week' : `${fmtUsd(f.weekly_usd)}/week`,
  };
}

function fmtUsd(n: number): string {
  return Number.isInteger(n) ? `$${n.toLocaleString('en-US')}` : `$${n.toFixed(2)}`;
}

const CORE_ACTION: Record<Playbook, (name: string, chain: string, capital: number, asset: string) => string> = {
  lending: (name, chain, capital, asset) => `Supply $${capital} of ${asset} to ${name} on ${chain}, then borrow a small amount against it and repay, so both sides of the market see the wallet.`,
  credit: (name, chain, capital, asset) => `Supply $${capital} of ${asset} to one of ${name}'s pools on ${chain}: the capital funds borrowers the protocol itself underwrites, and the supply position is the wallet's track record.`,
  collateral: (name, chain, capital, asset) => `Supply $${capital} of ${asset} as collateral through ${name} on ${chain}; the networks and vaults that build on it draw on that collateral, and the supply record is the wallet's footprint.`,
  cdp: (name, chain, capital, asset) => `Open a collateral position through ${name} on ${chain}: deposit about $${capital} of collateral and draw a small amount of the stablecoin it issues or manages, keeping the position comfortably over-collateralised.`,
  dex: (name, chain, capital, asset) => `Provide $${capital} of liquidity to a main pool on ${name} on ${chain} and make one swap through the same wallet.`,
  subnet: (name, chain, capital, asset) => `Acquire $${capital} of ${asset} and stake it into one of ${name}’s subnets on ${chain}: the stake is held in the subnet’s own token and earns a share of its emissions.`,
  derivatives: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} as margin on ${name} on ${chain} and open one small hedged position, then close it inside the same session.`,
  curator: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} into one of the vaults ${name} curates on ${chain} and hold the vault shares in the same wallet.`,
  index: (name, chain, capital, asset) => `Mint $${capital} of the index position ${name} issues on ${chain} and hold it whole rather than trading its components.`,
  yield: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} into ${name} on ${chain} and keep it there; the small weekly top-ups in step 3 are part of the plan, not a disturbance.`,
  basis: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} into the strategy vault ${name} runs on ${chain}; the vault works the position, the wallet's job is to stay in it.`,
  rwa: (name, chain, capital, asset) => `Mint $${capital} of the yield-bearing asset ${name} issues on ${chain} and hold it in the farming wallet.`,
  staking: (name, chain, capital, asset) => `Stake $${capital} of the base asset through ${name} on ${chain} and keep the staking receipt in the wallet.`,
  btc: (name, chain, capital) => `Deposit about $${capital} of BTC into ${name} on ${chain} and hold the receipt position it issues in the farming wallet.`,
  stablecoin: (name, chain, capital, asset) => `Mint or buy $${capital} of the stablecoin ${name} issues on ${chain} and hold it in the farming wallet rather than swapping out of it.`,
  chain: (name, chain, capital, asset) => `Bridge $${capital} of ${asset} through ${name} on ${chain} and use the bridged funds in one app on the far side.`,
  network: (name, chain, capital, asset) => `Put $${capital} of ${asset} to work on ${name}’s network (${chain}): stake or deposit it in one of the network’s own first apps and keep the position in the farming wallet.`,
  privacy: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} into ${name} on ${chain}, in one of the fixed denominations its own interface offers, and keep the deposit note offline — it is the only way back to the funds.`,
  prediction: (name, chain, capital, asset) => `Fund $${capital} of ${asset} on ${chain} and take one small position in a liquid market on ${name}, sized to be held to settlement.`,
  payments: (name, chain, capital, asset) => `Fund the ${name} account with $${capital} of ${asset} on ${chain} and make one ordinary payment or transfer through it — one you would make anyway.`,
  paynetwork: (name, chain, capital, asset) => `Open one payment channel of about $${capital} of ${asset} from a Lightning wallet whose keys you hold — one on-chain transaction on ${chain} anchors it — and make one ordinary payment through ${name}, one you would make anyway.`,
  insurance: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} into one of ${name}'s underwriting pools on ${chain}; underwriting capital is what the protocol counts, so size it to be left alone.`,
  otc: (name, chain, capital, asset) => `Complete one ordinary trade of about $${capital} through ${name} on ${chain}, from listing or taking an offer to settlement.`,
  cedfi: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} into the earn product ${name} offers on ${chain} and leave it there; with a centralised product the deposit record is the whole position.`,
  governance: (name, chain, capital, asset) => `Put about $${capital} of ${asset} to work in ${name} on ${chain} in the way its own site describes for participants, and complete any registration that site itself asks for.`,
  generic: (name, chain, capital, asset) => `Deposit $${capital} of ${asset} into ${name} on ${chain} and keep the position open in the farming wallet.`,
};

const PICK: Partial<Record<Playbook, (chain: string, asset: string) => string>> = {
  lending: (chain, asset) => `Use the ${asset} market its own interface lists on ${chain}.`,
  credit: (chain) => `Use the largest pool its own interface lists on ${chain}.`,
  collateral: (chain) => `Use the largest vault its own interface lists on ${chain}.`,
  dex: (chain) => `Use the deepest pool its own interface lists on ${chain}.`,
  subnet: (chain) => `Use the subnet list its own interface shows on ${chain}; choose by what the subnet does, not by the size of its emissions.`,
  curator: (chain) => `Use the largest vault its own interface lists on ${chain}; if you cannot reach it from the official site, stop.`,
  yield: (chain) => `Use the main vault its own interface lists on ${chain}.`,
  basis: (chain) => `Use the main strategy vault its own interface lists on ${chain}.`,
  insurance: (chain) => `Use the largest underwriting pool its own interface lists on ${chain}.`,
};

const RISK: Partial<Record<Playbook, string>> = {
  lending: 'Risk: a borrowed position can be liquidated if prices move; keep the borrow small against the supply.',
  credit: 'Risk: an underwritten pool can default or pause withdrawals; this is credit exposure, not a savings account.',
  collateral: 'Risk: supplied collateral can be slashed or locked by the networks that draw on it; read the terms on its own page first.',
  cdp: 'Risk: if the collateral falls in price the position can be liquidated; over-collateralise and watch the ratio.',
  dex: 'Risk: liquidity positions carry impermanent loss; the capital is not principal-protected.',
  subnet: 'Risk: the stake is priced in the subnet’s own token, not in TAO; what comes back can be less TAO than went in.',
  derivatives: 'Risk: perpetual positions can be liquidated and charge funding while open; small size, no overnight exposure.',
  curator: 'Risk: the curator can change the vault’s allocation and the shares follow it; the deposit is not guaranteed.',
  index: 'Risk: the index holds its components’ risks together; its value can fall with them.',
  yield: 'Risk: the deposit sits in smart contracts and is not guaranteed; yield is whatever the vault actually earns.',
  basis: 'Risk: strategy and leveraged vaults can unwind at a loss; the return is not a deposit rate.',
  rwa: 'Risk: real-world assets redeem on the issuer’s schedule and can default; the token is a claim, not the asset.',
  staking: 'Risk: staked assets can be slashed and unbonding can take days or weeks; the receipt can trade below the stake.',
  btc: 'Risk: the receipt is a claim on the protocol, not BTC in your own custody; if the protocol fails, the claim can fail with it.',
  stablecoin: 'Risk: a stablecoin can lose its peg; hold only what you are willing to see trade below a dollar.',
  chain: 'Risk: bridges are a common point of failure; move only what the plan needs and test the way back with a small amount first.',
  network: 'Risk: a young network carries contract risk in its first apps and bridge risk on the way in; the position is not guaranteed.',
  privacy: 'Risk: the deposit note is the only claim on the funds — lose it and the deposit is unrecoverable; denominations are fixed, so the position cannot be topped up in small pieces.',
  prediction: 'Risk: a prediction position can settle at zero; size every position as money that can be lost entirely.',
  payments: 'Risk: an account balance is a claim on the provider; keep only working funds in it.',
  paynetwork: 'Risk: the balance sits in a multisig your own wallet co-signs — self-custody, not a claim on any provider; lose the wallet backup and the funds are gone with it.',
  insurance: 'Risk: underwriting capital is consumed by claims; a pool can pay out less than was deposited.',
  otc: 'Risk: a trade is only as safe as its settlement; settle inside the marketplace’s own flow, never off-platform.',
  cedfi: 'Risk: a centralised product is custodial; if the platform fails, the deposit is an unsecured claim.',
  governance: 'Risk: participation positions are still investments; their value can fall and any vote carries no promised return.',
  generic: 'Risk: the deposit sits in smart contracts and is not guaranteed.',
};

const WEEKLY_ACTION: Record<Playbook, string> = {
  lending: 'one small supply, borrow or repay',
  credit: 'one small additional supply or a claim of pool yield',
  collateral: 'one small additional supply',
  cdp: 'one small collateral top-up, or a small mint and burn of the stablecoin',
  dex: 'one swap or a small liquidity top-up',
  subnet: 'one small additional stake into the same subnet, or a claim of the emissions it has earned',
  derivatives: 'one small position opened and closed inside one session',
  curator: 'one small deposit into the same curated vault',
  index: 'one small mint, or a rebalance the index itself schedules',
  yield: 'one small deposit or a claim of accrued yield',
  basis: 'one small deposit into the same strategy vault',
  rwa: 'one small additional mint',
  staking: 'one small stake or a claim of staking rewards',
  btc: 'one small additional deposit',
  stablecoin: 'one small mint or buy',
  chain: 'one small bridge transfer in either direction',
  network: 'one small deposit, stake or transfer on the network',
  privacy: 'no weekly top-up — a privacy pool is used once and then left alone; any later use starts from a fresh wallet, never by feeding the same one',
  prediction: 'one small position in a current market',
  payments: 'one ordinary payment or transfer you would make anyway',
  paynetwork: 'one ordinary payment through the network, routed over your own channel — one you would make anyway',
  insurance: 'one small addition to the same underwriting pool',
  otc: 'one small trade carried to settlement',
  cedfi: 'one small deposit or a claim of accrued yield',
  governance: 'one vote, delegation check or action its own governance page lists',
  generic: 'one small deposit',
};

const CARE_ACTION: Record<Playbook, string> = {
  lending: 'Check the position weekly and keep its health factor comfortably above the liquidation line the interface shows.',
  credit: 'Check the pool page weekly; underwritten pools can pause withdrawals, so know the exit terms before you need them.',
  collateral: 'Check the position weekly; the networks drawing on the collateral set its lock terms, so learn them before you supply more.',
  cdp: 'Check the vault weekly and top up collateral before its ratio drifts anywhere near the liquidation line.',
  dex: 'Check the position weekly and keep it in the pool you chose; if that pool is wound down or its terms change, withdraw and re-open in the pool its own interface now lists as main.',
  subnet: 'Check the stake weekly, and learn the exit before you need it: unstaking swaps the stake back through the subnet’s own pool at that day’s price, so the wait is not the cost — the price is, and staked TAO cannot work anywhere else meanwhile.',
  derivatives: 'Never leave a position unmonitored overnight; every trade is opened and closed inside one session.',
  curator: 'Read the vault page weekly: a curator can change the vault’s allocation, and the shares follow it either way.',
  index: 'Check the index page weekly for rebalances and take part only when the index itself schedules one.',
  yield: 'Check the position weekly and claim accrued yield only when the claim costs less than it pays.',
  basis: 'Check the strategy page weekly; these vaults can queue withdrawals, so learn the queue before you need the exit.',
  rwa: 'Check the asset page weekly for redemption windows: real-world assets often redeem on a schedule, not on demand.',
  staking: 'Check the staking page weekly and learn the unbonding period before you stake, not when you want out.',
  btc: 'Check the position weekly and keep the withdrawal path tested with one small transfer of your own.',
  stablecoin: 'Check the peg weekly on the protocol’s own page; a stablecoin position is only as calm as its peg.',
  chain: 'Keep most funds on the side you use weekly; bridging back and forth for its own sake only burns fees.',
  network: 'Check the network’s own page weekly and keep the withdrawal path tested with one small transfer of your own.',
  privacy: 'Keep the deposit note offline and untouched; the position needs no weekly attention, and attention from the same wallet is exactly what a privacy pool exists to avoid.',
  prediction: 'Hold positions to settlement rather than churning them; a settled record is the activity that counts.',
  payments: 'Keep the account in ordinary use and never route a payment you would not make anyway just to look active.',
  paynetwork: 'Check the channel weekly; a channel that closes settles its balance back on-chain, so keep a small on-chain reserve for the closing fee and the wallet backup offline.',
  insurance: 'Check the pool weekly: underwriting capital is locked against claims, so treat the lock-up as part of the cost.',
  otc: 'Settle every trade fully and keep counterparty messages on the platform the marketplace itself provides.',
  cedfi: 'Check the balance weekly on the platform itself and keep withdrawals tested with one small amount of your own.',
  governance: 'Follow its governance page weekly; participation windows open and close, and a missed window counts for nothing.',
  generic: 'Check the position weekly on the protocol’s own page and keep it in good standing.',
};

const HOLD: Partial<Record<Playbook, (name: string, chain: string, hold: number, capital: number) => { text: string; cost: string }>> = {
  derivatives: (_name, _chain, hold, capital) => ({
    text: `Keep the margin deposit in the account for at least ${hold} days and trade only in short sessions inside that window; no position is left open between sessions.`,
    cost: `the $${capital} stays as margin, at the risks named in step 2`,
  }),
  prediction: (_name, _chain, hold, capital) => ({
    text: `Keep taking small positions across at least ${hold} days, holding each to settlement rather than closing early.`,
    cost: `the $${capital} in open positions can settle to zero`,
  }),
  payments: (_name, _chain, hold) => ({
    text: `Keep the account in ordinary use for at least ${hold} days: payments you would make anyway, through the same account, spread across the window.`,
    cost: 'no position is held; the balance is working money, not an investment',
  }),
  paynetwork: (_name, _chain, hold) => ({
    text: `Keep at least one channel open for at least ${hold} days and the wallet in ordinary use across the window: payments you would make anyway, routed over the network.`,
    cost: 'the channel balance stays in your own wallet; nothing is held by a provider',
  }),
  chain: (_name, chain, hold, capital) => ({
    text: `Keep the bridged funds working on ${chain} for at least ${hold} days before bridging back.`,
    cost: `the $${capital} stays on the far side, at bridge and contract risk`,
  }),
  cedfi: (_name, _chain, hold, capital) => ({
    text: `Leave the deposit in place for at least ${hold} days.`,
    cost: `the $${capital} stays with the platform, at the custodial risk named in step 2`,
  }),
  otc: (_name, _chain, hold) => ({
    text: `Keep making small trades across at least ${hold} days, settling every one in full; a settled trade leaves no position behind — what carries across the window is the account’s trading record, not a holding.`,
    cost: 'no position is held between trades; each trade settles in full',
  }),
};

function chainOf(p: SnapshotProtocol): string {
  if (p.chains.length === 0) return 'its main chain';
  return p.chains.find((c) => LOW_FEE_CHAINS.has(c)) ?? p.chains[0]!;
}

function capitalFor(_p: SnapshotProtocol): number {
  return ECON_DEFAULTS.deposit;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

const WINDOW_NOTE =
  'The window is this plan’s own rule, set by the protocol’s age (60 days under six months old, 45 under a year, 30 beyond); the protocol publishes no such requirement.';

export interface FarmMeta {
  chain: string;
  asset: string;
  capital_usd: number;
  hold_days: number;
  setup_fee: string;
  weekly_fee: string;
  setup_gas_usd: number;
  weekly_gas_usd: number;
  setup_hours: number;
  weekly_hours: number;
  playbook: Playbook;
}

export interface EconParams {
  deposit: number;
  drop_pct: number;
  horizon_wk: number;
  tbill_apr: number;
  hurdle_hr: number;
}

export const ECON_DEFAULTS: EconParams = {
  deposit: 10000,
  drop_pct: 7.0,
  horizon_wk: 12,
  tbill_apr: 0.04,
  hurdle_hr: 25,
};

export interface FarmEconomics {
  slice_share: number;
  expected_drop_usd: number;
  fees_usd: number;
  tbill_usd: number;
  total_cost_usd: number;
  hours: number;
  net_cash_usd: number;
  net_usd: number;
  net_per_hour: number;
  breakeven_drop_pct: number | null;
  verdict: 'FARM' | 'THIN' | 'SKIP';
}

/** Expected farm economics: impliedUsd ALREADY embeds token_odds (no double multiplication). */
export function farmEconomics(
  impliedUsd: number,
  tvlUsd: number,
  fm: FarmMeta,
  opts: EconParams = ECON_DEFAULTS,
): FarmEconomics {
  const slice = opts.deposit / (tvlUsd + opts.deposit);
  const expectedDrop = impliedUsd * (opts.drop_pct / 100) * slice;
  const feesUsd = fm.setup_gas_usd + fm.weekly_gas_usd * opts.horizon_wk;
  const tbillUsd = opts.deposit * opts.tbill_apr * (opts.horizon_wk / 52);
  const totalCostUsd = feesUsd + tbillUsd;
  const hours = fm.setup_hours + fm.weekly_hours * opts.horizon_wk;
  const netCash = expectedDrop - feesUsd;
  const netUsd = expectedDrop - totalCostUsd;
  const netPerHour = hours > 0 ? netUsd / hours : 0;
  const denom = impliedUsd * slice;
  const beDrop = denom > 0 ? (totalCostUsd / denom) * 100 : null;
  const verdict: 'FARM' | 'THIN' | 'SKIP' =
    netUsd > 0 && netPerHour >= opts.hurdle_hr ? 'FARM' : netCash > 0 ? 'THIN' : 'SKIP';
  return {
    slice_share: slice,
    expected_drop_usd: Math.round(expectedDrop * 100) / 100,
    fees_usd: Math.round(feesUsd * 100) / 100,
    tbill_usd: Math.round(tbillUsd * 100) / 100,
    total_cost_usd: Math.round(totalCostUsd * 100) / 100,
    hours: Math.round(hours * 100) / 100,
    net_cash_usd: Math.round(netCash * 100) / 100,
    net_usd: Math.round(netUsd * 100) / 100,
    net_per_hour: Math.round(netPerHour * 100) / 100,
    breakeven_drop_pct: beDrop === null ? null : Math.round(beDrop * 1000) / 1000,
    verdict,
  };
}

interface FarmPlanContext {
  book: Playbook;
  capital: number;
  hold: number;
  bridgeSource: string | null;
  bridgeDest: string | undefined;
  chain: string;
  workingChain: string;
  asset: string;
  fees: { setup: string; weekly: string };
}

function farmPlanContext(p: SnapshotProtocol, age: number | null): FarmPlanContext {
  const rawBook = playbookFor(p.category);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const bridgeSource = rawBook === 'chain' && p.chains.length > 0 ? p.chains[0]! : null;
  const bridgeDest = bridgeSource !== null ? p.chains.find((c) => c !== bridgeSource) : undefined;
  const chain = bridgeSource ?? chainOf(p);
  const book: Playbook =
    rawBook === 'payments' && p.category !== 'Crypto Card Issuer' && SELF_CUSTODY_NETWORK_CHAINS.has(chain)
      ? 'paynetwork'
      : rawBook === 'dex' && SUBNET_STAKING_CHAINS.has(chain)
        ? 'subnet'
        : rawBook;
  const workingChain = book === 'chain' && bridgeDest !== undefined ? `${chain} -> ${bridgeDest}` : chain;
  const asset = book === 'privacy' ? (NATIVE_ASSET.get(chain) ?? assetFor(chain)) : assetFor(chain);
  const fees = feesFor(chain, book);
  return { book, capital, hold, bridgeSource, bridgeDest, chain, workingChain, asset, fees };
}

/** Structured farm summary derived identically to farmSteps() for UI cards, economics and CSV export. */
export function farmMeta(p: SnapshotProtocol, age: number | null): FarmMeta {
  const ctx = farmPlanContext(p, age);
  const numFees = numericFeesFor(ctx.chain, ctx.book);
  const eff = effortFor(ctx.book, p.chains.length, ctx.chain);
  return {
    chain: ctx.workingChain,
    asset: ctx.asset,
    capital_usd: ctx.capital,
    hold_days: ctx.hold,
    setup_fee: ctx.fees.setup,
    weekly_fee: ctx.fees.weekly,
    setup_gas_usd: numFees.setup_usd,
    weekly_gas_usd: numFees.weekly_usd,
    setup_hours: eff.setupHours,
    weekly_hours: eff.weeklyHours,
    playbook: ctx.book,
  };
}

/** A protocol's farm plan: six steps with snapshot-derived costs and exact times. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const { book, capital, hold, bridgeSource, bridgeDest, chain, asset } = farmPlanContext(p, age);
  const numFees = numericFeesFor(chain, book);
  const eff = effortFor(book, p.chains.length, chain);
  const wkCount = ECON_DEFAULTS.horizon_wk;
  const tbillCost = Math.round(capital * ECON_DEFAULTS.tbill_apr * (wkCount / 52) * 100) / 100;
  const weeklyGasTotal = Math.round(numFees.weekly_usd * wkCount * 100) / 100;
  const multiChain =
    p.chains.length > 1
      ? book === 'chain' && bridgeDest !== undefined
        ? ` ${p.name} lists ${p.chains.length} chains; this plan bridges from ${bridgeSource} to ${bridgeDest} and works on the far side.`
        : ` ${p.name} lists ${p.chains.length} chains; work on ${chain} only${chain !== p.chains[0] ? ' — the cheapest of its own chains for fee efficiency' : ''}, one chain done properly beats five done thinly.`
      : '';
  const pick = PICK[book]?.(chain, asset);
  const risk = RISK[book];
  const coreAction =
    book === 'chain' && bridgeDest !== undefined
      ? `Bridge $${capital.toLocaleString('en-US')} of ${asset} from ${bridgeSource} to ${bridgeDest} through ${p.name} and use the bridged funds in one app on the far side.`
      : CORE_ACTION[book](p.name, chain, capital, asset);
  const core = coreAction + (pick ? ` ${pick}` : '') + (risk ? ` ${risk}` : '');
  const holdVariant = HOLD[book]?.(p.name, book === 'chain' && bridgeDest !== undefined ? bridgeDest : chain, hold, capital);
  const holdStep =
    holdVariant !== undefined
      ? {
          text: `${holdVariant.text}${book === 'chain' || book === 'cedfi' || book === 'paynetwork' ? ` ${CARE_ACTION[book]}` : ''}`,
          cost: `${fmtUsd(tbillCost)} 4% T-bill opportunity cost (${wkCount}w benchmark) plus ${holdVariant.cost}`,
        }
      : {
          text: `Hold the position for at least ${hold} days (${wkCount}w benchmark). ${CARE_ACTION[book]}`,
          cost: `${fmtUsd(tbillCost)} 4% T-bill opportunity cost (${wkCount}w) while $${capital.toLocaleString('en-US')} stays at step-2 risk`,
        };
  const setupWallet =
    book === 'paynetwork'
      ? 'a fresh self-custody Lightning wallet — one that opens channels under keys you hold —'
      : walletFor(chain);
  return [
    {
      text: `Set up ${setupWallet} that holds only the funds you plan to farm with, and keep its seed phrase offline on paper.${multiChain}`,
      cost: '$0 (offline work; no transaction made)',
      time: `${eff.step1Min} minutes (${(eff.step1Min / 60).toFixed(2)}h)`,
    },
    {
      text: `${core} Benchmark deposit $${capital.toLocaleString('en-US')} scales pro-rata in the dashboard calculator, not a protocol minimum.`,
      cost: `$${capital.toLocaleString('en-US')} working capital + ${fmtUsd(numFees.setup_usd)} ${chain} setup gas`,
      time: `${eff.step2Min} minutes (${(eff.step2Min / 60).toFixed(2)}h)`,
    },
    book === 'privacy'
      ? {
          text: `Do nothing weekly: ${WEEKLY_ACTION[book]}. No points, eligibility or airdrop rules are published for this protocol; leaving a privacy deposit untouched is this plan’s own standard.`,
          cost: '$0 weekly gas (0 transactions)',
          time: `0h/week (0.00h over ${wkCount}w)`,
        }
      : {
          text: `Repeat one small action each week: ${WEEKLY_ACTION[book]} on ${p.name}, from the same wallet. No points or airdrop rules are published; the weekly rhythm is this plan’s own standard.`,
          cost: `${fmtUsd(numFees.weekly_usd)}/week gas (${fmtUsd(weeklyGasTotal)} over ${wkCount}w)`,
          time: `${eff.weeklyMin} minutes/week (${((eff.weeklyMin * wkCount) / 60).toFixed(2)}h over ${wkCount}w)`,
        },
    {
      text: `${holdStep.text} ${WINDOW_NOTE}`,
      cost: holdStep.cost,
      time: `${hold}d min (${wkCount}w eval)`,
    },
    book === 'paynetwork'
      ? {
          text: `${p.name} is an open protocol, not a company: it has no official site, no support desk and no rewards to claim. Any “claim now” message, post or ad in its name is theft by construction; verify only via independent docs.`,
          cost: '$0 (never pay anyone to claim)',
          time: '5 minutes (0.08h)',
        }
      : {
          text: `If ${p.name} ever offers rewards, verify only on its official site reached by your own bookmark — never a claim link from a message, post or ad. Treat any “claim now” link as theft.`,
          cost: '$0 (never pay anyone to claim)',
          time: '5 minutes (0.08h)',
        },
    {
      text:
        book === 'payments'
          ? 'Log the account, dates, fees and balances in a farm log so the position can be audited or unwound cleanly.'
          : book === 'paynetwork'
            ? 'Log the wallet, channel, dates and fees in a farm log so the position can be audited or closed cleanly.'
            : 'Log the wallet, dates, gas paid and transaction hashes in a farm log so the position can be audited or unwound cleanly.',
      cost: `$0 log (~${fmtUsd(numFees.setup_usd)} exit gas on unwind)`,
      time: '5 minutes (0.08h audit/log)',
    },
  ];
}
