const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

async function checkDeployment() {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(60000);
    const api=page.context().request,base='https://govchain-api-ucoc.onrender.com/api/v1';
    const user={email:'release-'+crypto.randomUUID()+'@example.invalid',password:'Aa1!'+crypto.randomBytes(18).toString('hex'),name:'Portfolio Release Test'};
    const register=await api.post(base+'/auth/register',{data:user,timeout:90000});assert.equal(register.status(),201);
    const login=await api.post(base+'/auth/login',{data:{email:user.email,password:user.password}});assert.equal(login.status(),200);
    const token=(await login.json()).data.token;
    const title='Synthetic portfolio release check';
    const submitted=await api.post(base+'/issues',{headers:{Authorization:'Bearer '+token},data:{title,category:'drainage',description:'Synthetic deployment verification for the public portfolio demo.',isPublic:true}});
    assert.equal(submitted.status(),201);const issue=(await submitted.json()).data.issue;
    assert.match(issue.trackingId,/^ISS-\d{4}-\d{11}$/);
    await page.goto('https://govchain-self.vercel.app/track/'+issue.trackingId);
    await page.getByText(title,{exact:true}).first().waitFor();
    console.log('Registered, logged in, submitted and tracked '+page.url());
  } finally {
    await browser.close();
  }
}

checkDeployment().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
