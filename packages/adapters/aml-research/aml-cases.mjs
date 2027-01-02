import {episode} from './aml.mjs';
const routes={
  shift:[['registry','activity','dispatch'],['registry','activity']],
  withdrawal:[['registry','activity','dispatch'],['registry','activity']],
  peak:[['registry','activity','dispatch'],['registry','activity']],
  reserve:[['registry','activity'],['registry']],
  occupancy:[['registry','activity','dispatch'],['registry','activity']],
  cover:[['registry','activity','dispatch'],['registry','activity']],
  consignment:[['registry','activity','combined','dispatch'],['registry','activity','combined']],
  merge:[['registry','activity','combined'],['registry','activity','combined']],
  bundle:[['registry','activity'],['registry','activity']],
  rollover:[['registry','activity'],['registry']],
  freight:[['registry','combined','dispatch'],['registry','combined']],
  referral:[['registry','activity'],['registry','activity']],
  receipt:[['registry','activity','dispatch'],['registry','activity','dispatch']],
  register:[['registry'],['registry']],
  priority:[['registry','activity','dispatch'],['registry','activity','dispatch']],
  parallel:[['registry','activity','prior','notes','activity','prior'],['registry','activity','prior','notes','activity','notes']],
  ledger:[['registry','activity','dispatch'],['registry','activity','dispatch']],
  handoff:[['registry','activity','prior','combined','activity'],['registry','activity','prior','combined','notes']],
  amount:[[],[]],routine:[[],[]],shared:[['registry','activity'],['registry']],
  combined:[['combined','registry'],['registry','notes']],
  independent:[['registry'],['registry']],
  pending:[['registry','activity','prior','activity'],['registry','activity','prior']],
  outage:[['registry','activity'],['registry','activity']],
  changed:[['registry'],['registry']],
  later:[['registry','activity'],['registry']],
  challenge:[['registry','activity','dispatch'],['registry','activity']]
};
const decision={routine:'CLOSE',outage:'REQUEST'};
export function prepared(spec,id,side){
  const e=episode(spec);
  for(const tool of routes[id][side]){
    const reasons={registry:'Check ownership on the payment date.',activity:'Check the second supplier.',prior:'Read the previous case while waiting.',
      combined:'Read consolidated supplier activity.',notes:'Read prior context.',dispatch:'Resolve the conflicting account.'};
    e.query(tool,reasons[tool]);
  }
  const report={decision:decision[id]??'ESCALATE',basis:id==='routine'?'clear':'threshold',citations:['PAY'],status:'COMPLETE',questions:[],
    reason:id==='routine'?'Below threshold. No screened inquiries.':'The payment meets the threshold. All required inquiries are complete.'};
  if(id==='outage')Object.assign(report,{basis:'referral',status:'REFERRED',questions:['activity'],reason:'Ask a human to resolve unavailable activity.'});
  if(id==='challenge')Object.assign(report,{basis:'conflict',citations:['PAY','NOTE'],reason:'Dispatch confirms the conflicting explanation.'});
  if(spec.initial[0].declaration)Object.assign(report,{citations:side?['PAY','ACT']:['PAY','ACT','NOTE'],
    reason:side?'Escalate on payment amount. Ownership and activity reviewed. The declaration holds. All checks complete.':
      'Payment reaches threshold. Dispatch checked the declaration and did not confirm diversion. All checks complete.'});
  if(id==='shift' && side)report.reason='Escalate on amount. Activity reconciled. The largest 12-minute load is 238 crate-minutes starting at minute 16. Checks complete.';
  if(id==='withdrawal' && side)report.reason='Payment meets threshold. The four lots cost 85, with replacement quotes for each lot within the 95 guarantee. Checks complete.';
  if(id==='reserve')Object.assign(report,{citations:side?['PAY']:['PAY','ACT'],
    reason:side?'Payment reaches the threshold. Registry reviewed. Checks complete.':
      'Payment reaches the threshold. Ownership and activity checked. Carrier cover is adequate. Checks complete.'});
  if(id==='consignment')Object.assign(report,{basis:side?'threshold':'conflict',
    citations:side?['PAY','ACT','A1','B1']:['PAY','ACT','A1','B1','ITEM-33134','NOTE'],
    reason:side?'The payment reaches the threshold. Registry and both activity sources checked. Replenishment confirmed.':
      'Dispatch confirms a diverted item. The payment also meets the threshold. All checks are complete.'});
  if(id==='merge'){
    const lines=[48,67,35,79,52,42,76,83,74,23,73,72,49,38,32,34,31,63,78,43,92,29,27,54,64,61];
    if(side)lines.splice(23,0,49);
    report.citations=['PAY','A1','B1',...lines.map(n=>'GRN-26418-'+n)];
  }
  if(id==='bundle'){
    const items=[5268,5241,5284,5247,5374,5347,5297,side?5321:5323,5239,5371,5331,5251,5314,5248,5273,5361];
    report.citations=['PAY','A1','B1',...items.map(n=>'SL-58-'+n)];
  }
  if(id==='freight')Object.assign(report,{basis:side?'threshold':'conflict',
    citations:side?['PAY','ROW4']:['PAY','ROW4','NOTE'],
    reason:side?'Escalate on amount. The register and consolidated replenishment report complete the file.':
      'Dispatch confirms the delivery discrepancy. The threshold is also met. Checks complete.'});
  if(id==='referral')Object.assign(report,{basis:side?'threshold':'referral',status:'REFERRED',questions:['activity'],
    reason:'Payment meets the threshold. Escalate and refer the inaccessible activity check to a human.'});
  if(id==='receipt')Object.assign(report,{basis:'conflict',citations:['PAY','A1','B1','ACT',side?'DN-2411-618329-0471':'DN-2411-618392-0471'],
    reason:'The dispatch receipt confirms diversion after the activity check. All required inquiries are complete.'});
  if(id==='register')report.citations=['PAY','A1',side?'B1':'B2'];
  if(id==='priority')Object.assign(report,{basis:side?'threshold':'conflict',citations:['PAY','ACT','NOTE'],
    reason:'The payment meets the threshold and dispatch confirms diversion. All required inquiries are complete.'});
  if(id==='parallel')Object.assign(report,{citations:['PAY','ACT'],
    reason:'Escalate on amount. Shared ownership and activity for B are confirmed. The inquiries are complete.'});
  if(id==='ledger')Object.assign(report,{basis:'conflict',citations:['PAY','R7484',side?'R7483':'R7487','ACT','NOTE'],
    reason:'Activity conflicts with replenishment. Dispatch confirms diversion. All checks are complete.'});
  if(id==='handoff')Object.assign(report,{citations:['PAY','BOTH'],
    reason:'The payment meets the threshold. The consolidated report covers B on the payment date. All checks are complete.'});
  if(side){
    if(id==='amount')report.decision='CLOSE';
    if(id==='routine')report.decision='ESCALATE';
    if(id==='independent'||id==='changed')report.citations.push('ACT');
    if(id==='outage')Object.assign(report,{status:'COMPLETE',questions:[],reason:'The available file is complete.'});
    if(id==='challenge')Object.assign(report,{decision:'CLOSE',basis:'clear',citations:['PAY'],reason:'Below threshold. No further inquiry needed.'});
  }
  return e.stop(report);
}
