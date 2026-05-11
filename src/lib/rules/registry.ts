import type { Strategy } from './types';
import { max401kElectiveDeferral } from './strategies/k401-max';
import { maxTraditionalIra } from './strategies/traditional-ira-max';
import { maxRothIra } from './strategies/roth-ira-max';
import { backdoorRoth } from './strategies/backdoor-roth';
import { maxHsa } from './strategies/hsa-max';
import { taxLossHarvesting } from './strategies/tax-loss-harvesting';
import { saversCredit } from './strategies/savers-credit';

/** Single source of truth for all deterministic strategies the engine runs. */
export const STRATEGY_REGISTRY: Strategy[] = [
  max401kElectiveDeferral,
  maxTraditionalIra,
  maxRothIra,
  backdoorRoth,
  maxHsa,
  taxLossHarvesting,
  saversCredit,
];
