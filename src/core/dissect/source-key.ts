import {createHash} from "node:crypto";
// 仅消除排版差异，正文中的数字、标点与章名均参与匹配。
export function sourceKey(text:string){
 return createHash("sha256").update(text.normalize("NFC").replace(/\s+/gu,"")).digest("hex");
}
