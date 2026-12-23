export type OperationStage = 'Detect' | 'Analyse' | 'Verify' | 'Decide' | 'Act' | 'Learn';

export const OPERATION_STAGES: OperationStage[] = ['Detect', 'Analyse', 'Verify', 'Decide', 'Act', 'Learn'];

export interface OperationState {
  stage: OperationStage;
  subOp: string;
}

export function mapEventToOperation(
  runState: string,
  streamEvents: Array<{ subject?: string; payload?: Record<string, any> }>,
  approvalPending: boolean,
  burnPerMin?: number,
): OperationState {
  const st = String(runState || '').toUpperCase();
  if (approvalPending || st === 'NEEDS_APPROVAL') {
    const costNote = burnPerMin && burnPerMin > 0 ? ` · costing $${Math.round(burnPerMin)}/min` : '';
    return { stage: 'Decide', subOp: `Waiting for your approval${costNote}` };
  }
  if (st === 'SKILL_MATCH_PENDING') {
    return { stage: 'Analyse', subOp: 'Matched a known skill — choose apply or full analysis' };
  }
  if (st === 'COMPLETED' || st === 'VERIFIED') {
    return { stage: 'Learn', subOp: 'Verified recovery and recorded outcome' };
  }
  if (st === 'FAILED' || st === 'BLOCKED') {
    return { stage: 'Decide', subOp: `Run ended with ${st}` };
  }

  const last = streamEvents.length > 0 ? streamEvents[streamEvents.length - 1] : null;
  const subj = String(last?.subject || '');
  const p = last?.payload || {};

  if (subj.includes('phase4.stage')) {
    const stageName = String(p.stage || 'sandbox');
    if (stageName === 'fault_setup') return { stage: 'Verify', subOp: 'Sandbox: reproducing fault' };
    if (stageName === 'verification') return { stage: 'Verify', subOp: 'Sandbox: verifying fix' };
    return { stage: 'Verify', subOp: `Sandbox: ${stageName.replace(/_/g, ' ')}` };
  }
  if (subj.includes('phase3.debate.turn')) {
    const agent = String(p.agent || 'agent');
    return { stage: 'Analyse', subOp: `Debating (${agent} reviewing evidence)` };
  }
  if (subj.includes('skill.matched')) {
    return { stage: 'Analyse', subOp: 'Recalling memory & matching skills' };
  }
  if (subj.includes('phase1')) {
    return { stage: 'Detect', subOp: 'Collecting telemetry and detecting anomaly' };
  }
  if (st === 'RUNNING' || st === 'STARTING') {
    return { stage: 'Analyse', subOp: 'Pipeline running' };
  }
  return { stage: 'Detect', subOp: 'Idle — ready for next scenario' };
}
