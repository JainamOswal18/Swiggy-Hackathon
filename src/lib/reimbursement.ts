/** Simulated reimbursement progress, worked out from the time the bill was sent. */
export const REIMBURSE_STEPS = [
  { label: "Sent to faculty coordinator", after: 0 },
  { label: "Checked by treasurer", after: 6 },
  { label: "Approved by faculty coordinator", after: 14 },
  { label: "Reimbursed to club account", after: 24 },
] as const;

export function reimburseStep(submittedAt: number, now = Date.now()) {
  const s = (now - submittedAt) / 1000;
  let i = 0;
  REIMBURSE_STEPS.forEach((step, idx) => {
    if (s >= step.after) i = idx;
  });
  return i;
}
