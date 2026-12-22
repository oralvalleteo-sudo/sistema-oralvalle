const {spawnSync}=require('node:child_process');
const tests=[
  "tests/browser/commercial-launch.cjs",
  "tests/browser/system-checkup.cjs",
  "tests/browser/chat-widget.cjs",
  "tests/browser/chat-navigation.cjs",
  "tests/browser/presential-signing.cjs",
  "tests/browser/privacy.cjs",
  "tests/browser/photo-performance.cjs",
  "tests/browser/whatsapp-connection.cjs",
  "tests/browser/whatsapp-embedded.cjs",
  "tests/browser/whatsapp-nested.cjs",
  "tests/browser/whatsapp-sdk-loading.cjs",
  "tests/browser/whatsapp-coexistence.cjs",
  "tests/browser/admin-operations.cjs",
  "tests/browser/lab-payables.cjs",
  "tests/browser/lab-catalog.cjs",
  "tests/browser/lab-execution.cjs",
  "tests/browser/button-contrast.cjs",
  "tests/browser/crm-mobile-editor.cjs",
  "tests/browser/whatsapp-center.cjs",
  "tests/browser/whatsapp-direct.cjs",
  "tests/browser/user-access.cjs",
  "tests/browser/lab-care.cjs",
  "tests/browser/cash.cjs",
  "tests/browser/form-input-policy.cjs",
  "tests/browser/expense-review.cjs",
  "tests/browser/monthly-finance.cjs",
  "tests/browser/finance-category-future.cjs",
  "tests/browser/expense-import.cjs",
  "tests/browser/offline-clinic.cjs"
];
const failed=[];
for(const file of tests){console.log('=== '+file+' ===');const r=spawnSync(process.execPath,[file],{stdio:'inherit',timeout:180000});if(r.status!==0){failed.push(file);console.error(r.error||'Exit '+r.status);}}
console.log(JSON.stringify({total:tests.length,failed},null,2));if(failed.length)process.exitCode=1;
