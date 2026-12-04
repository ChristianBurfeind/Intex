// Private S3 media: only explicitly selected objects are exposed on the public site.
const { S3Client, ListObjectsV2Command, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { randomUUID } = require('node:crypto');
const bucket = process.env.S3_BUCKET;
const s3 = bucket ? new S3Client({}) : null;
const validKey = key => typeof key === 'string' && key.length < 400 && !key.includes('..') && (/^website-media\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(key) || /^[a-f0-9-]{36}\/\d+\.(jpg|jpeg|png|webp)$/.test(key));
const extMime = {jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'};
function ensure() { if (!s3) {const e = new Error('S3_BUCKET is not configured.'); e.status=503; throw e;} }
async function list() {
 ensure(); const keys=[]; let token;
 do {const result=await s3.send(new ListObjectsV2Command({Bucket:bucket,ContinuationToken:token,MaxKeys:1000}));
 for(const object of result.Contents||[]) if(validKey(object.Key)) keys.push(object.Key);
 token=result.IsTruncated?result.NextContinuationToken:null;
 } while(token && keys.length<3000);
 return keys.sort().reverse();
}
async function upload({data,mime}) {
 ensure(); if(!['image/jpeg','image/png','image/webp'].includes(mime)||typeof data!=='string'||data.length>9_000_000) throw Object.assign(new Error('Choose a JPG, PNG or WebP image under 5 MB.'),{status:400});
 const bytes=Buffer.from(data,'base64');
 if(bytes.length<12||bytes.length>5_000_000) throw Object.assign(new Error('Image must be under 5 MB.'),{status:400});
 const valid = mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216 || mime==='image/png'&&bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) || mime==='image/webp'&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
 if(!valid) throw Object.assign(new Error('The file does not match its image type.'),{status:400});
 const ext=Object.entries(extMime).find(([e,m])=>m===mime)[0]; const key=`website-media/${randomUUID()}.${ext}`;
 await s3.send(new PutObjectCommand({Bucket:bucket,Key:key,Body:bytes,ContentType:mime,ServerSideEncryption:'AES256'}));return key;
}
async function get(key) {ensure();if(!validKey(key)) throw Object.assign(new Error('Photo not found.'),{status:404});
 const result=await s3.send(new GetObjectCommand({Bucket:bucket,Key:key}));
 return {body:result.Body, mime:extMime[key.split('.').pop()]};
}
module.exports={list,upload,get,validKey,configured:Boolean(s3)};
