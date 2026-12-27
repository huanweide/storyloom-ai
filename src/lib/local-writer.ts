export function isLocalWriter(req:Request){
 const host=req.headers.get("host")??"";
 const origin=req.headers.get("origin");
 return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
  && (origin==="http://"+host||origin==="https://"+host)
  && !req.headers.has("forwarded") && !req.headers.has("x-original-host")
  && ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(req.headers.get("x-forwarded-for")??"127.0.0.1")
  && req.headers.get("content-type")?.split(";")[0].trim()==="application/json";
}
