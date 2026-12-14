import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.116.0";
import { readBoundedText, RequestBodyTooLargeError } from "../_shared/requestBody.ts";

const origins = new Set(["https://spacecallapp.store","https://www.spacecallapp.store","https://app.spacecallapp.store"]);
const headers = (req: Request) => {
  const origin=req.headers.get("origin") ?? "";
  return {"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Pragma":"no-cache","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
    "Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type",
    ...(origins.has(origin)?{"Access-Control-Allow-Origin":origin,"Vary":"Origin"}:{})};
};
const reply=(req:Request,status:number,data:Record<string,unknown>)=>new Response(JSON.stringify(data),{status,headers:headers(req)});
function b64url(bytes:Uint8Array){let s="";for(const b of bytes)s+=String.fromCharCode(b);return btoa(s).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
async function sha256(value:string){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,"0")).join("");}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(req)});
 if(req.method!=="POST")return reply(req,405,{error:"method_not_allowed"});
 const origin=req.headers.get("origin")??"";
 if(origin&&!origins.has(origin))return reply(req,403,{error:"origin_not_allowed"});
 const url=Deno.env.get("SUPABASE_URL")?.trim()??"";
 const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim()??"";
 const captchaSecret=Deno.env.get("TURNSTILE_SECRET_KEY")?.trim()??"";
 if(!url||!key||!captchaSecret)return reply(req,503,{error:"guest_support_unavailable"});
 let body:Record<string,unknown>;
 try{
  const raw=await readBoundedText(req,8192);const parsed=JSON.parse(raw);
  if(!parsed||typeof parsed!=="object"||Array.isArray(parsed))return reply(req,400,{error:"invalid_payload"});
  body=parsed as Record<string,unknown>;
 }catch(e){return reply(req,e instanceof RequestBodyTooLargeError?413:400,{error:"invalid_payload"});}
 const name=typeof body.name==="string"?body.name.trim():"";
 const phone=typeof body.phone==="string"?body.phone.trim():"";
 const email=typeof body.email==="string"?body.email.trim().toLowerCase():"";
 const captcha=typeof body.captchaToken==="string"?body.captchaToken:"";
 if(name.length<2||name.length>100||!/^\+?[0-9 ()-]{7,24}$/.test(phone)||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||captcha.length<10||captcha.length>4096)
  return reply(req,400,{error:"invalid_payload"});
 const ip=req.headers.get("cf-connecting-ip")?.trim()??"";
 if(!ip||ip.length>64)return reply(req,503,{error:"client_ip_unavailable"});
 const db=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:rateRows,error:rateError}=await db.rpc("consume_edge_rate_limit",{_key:"guest-support:intake:"+ip,_window_seconds:3600,_limit:5});
 if(rateError)return reply(req,503,{error:"temporarily_unavailable"});
 const rate=Array.isArray(rateRows)?rateRows[0]:rateRows;
 if(!rate?.allowed)return reply(req,429,{error:"rate_limited"});
 let captchaResult:Response;
 try{captchaResult=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({secret:captchaSecret,response:captcha,remoteip:ip})});}
 catch{return reply(req,503,{error:"captcha_unavailable"});}
 if(!captchaResult.ok)return reply(req,503,{error:"captcha_unavailable"});
 const verification=await captchaResult.json() as {success?:boolean;hostname?:string};
 if(!verification.success||!["spacecallapp.store","www.spacecallapp.store","app.spacecallapp.store"].includes(verification.hostname??""))
  return reply(req,403,{error:"captcha_failed"});
 const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
 const random=new Uint8Array(10);crypto.getRandomValues(random);
 const supportId="SC-"+[...random].map(x=>alphabet[x%alphabet.length]).join("");
 const tokenBytes=new Uint8Array(32);crypto.getRandomValues(tokenBytes);
 const sessionToken=b64url(tokenBytes);
 const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString();
 const {error}=await db.rpc("create_guest_support_case",{p_support_id:supportId,p_token_hash:await sha256(sessionToken),p_expires_at:expiresAt,p_contact:{name,phone,email}});
 if(error){
  // Database errors can contain rejected values or schema details; never log their message.
  console.error("guest support case creation failed",error.code??"unknown");
  return reply(req,503,{error:"temporarily_unavailable"});
 }
 return reply(req,201,{supportId,sessionToken,expiresAt,status:"pending",message:"Your request is awaiting support approval."});
});