'use strict';
const {createHash}=require('node:crypto');
const {readSample}=require('../lib/plaza');
const {policy}=require('../lib/paper-desk');
const first=readSample().items[0];
const digest=createHash('sha256').update('paperlens/paper/v1/doi:'+first.doi).digest('hex').slice(0,12);
const binding={notice:policy,paperCode:'PL-'+digest.toUpperCase().match(/..../g).join('-')};
function docFile(doi=first.doi){
  // A one-page ASCII PDF. Its only identifier comes from the bundled public fixture.
  const body='BT /F1 11 Tf 48 760 Td (Synthetic test, DOI '+doi+') Tj 0 -25 Td (Introduction) Tj 0 -19 Td (A test comparing 40 adults in each arm.) Tj 0 -23 Td (Methods) Tj 0 -19 Td (Data were collected anonymously for this demonstration.) Tj 0 -21 Td (Results) Tj 0 -19 Td (We found 20 events among the 40 adult participants.) Tj 0 -22 Td (Discussion) Tj 0 -19 Td (The study was simulated to test only the text extraction path.) Tj 0 -24 Td (References) Tj ET';
  const obj=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Count 1 /Kids [3 0 R] >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 850] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+body.length+' >>\nstream\n'+body+'\nendstream'];
  let s='%PDF-1.4\n',refs='0000000000 65535 f \n';
  obj.forEach((o,i)=>{refs+=String(s.length).padStart(10,'0')+' 00000 n \n';s+=i+1+' 0 obj\n'+o+'\nendobj\n';});
  s+='xref\n0 6\n'+refs+'trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n'+s.length+'\n%%EOF\n';
  return {path:'one.pdf',data:Buffer.from(s).toString('base64')};
}
const file=docFile();
const preview={...binding,source:'local',files:[file],fullText:'preview',mode:'rules',allowExcerpts:true};
const confirm={...binding,fullText:'confirm',mode:'shared',allowExcerpts:true};
module.exports={first,binding,preview,confirm,file,docFile};
