'use strict';
const QrCode=require('./qrcodegen.cjs');
const {deflateSync}=require('node:zlib');
const crypto=require('node:crypto');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const newCode=()=>'ADK1-'+crypto.randomBytes(20).toString('hex');
function int(n){const b=Buffer.alloc(4);b.writeUInt32BE(n>>>0);return b}
function chunk(type,data){
  const body=Buffer.concat([Buffer.from(type,'ascii'),data]);
  let crc=-1;
  for(const x of body){
    crc^=x;
    for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  return Buffer.concat([int(data.length),body,int(~crc)]);
}
// A four-module white border is retained when forwarding the attachment or photographing the screen.
function png(code){
  const qr=QrCode.encodeText(code,QrCode.Ecc.QUARTILE);
  const scale=12,size=(qr.size+8)*scale,stride=size+1;
  const rows=Buffer.alloc(size*stride,255);
  for(let y=0;y<size;y++){
    rows[y*stride]=0;
    const my=Math.floor(y/scale)-4;
    for(let x=0;x<qr.size;x++)if(qr.getModule(x,my)){
      const start=y*stride+1+(x+4)*scale;
      rows.fill(0,start,start+scale);
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([int(size),int(size),Buffer.from([8,0,0,0,0])])),
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]).toString('base64');
}
module.exports={digest,newCode,png};
