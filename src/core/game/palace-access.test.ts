import {describe,expect,it} from "vitest";
import {visitAction,visitView,townDestination,walkTo} from "./town-visit";
import {emptyJusticeState,openCase,setCaseStatus} from "./justice";
import {parseExtensions} from "./session-extensions";
import {palaceCast} from "./palace";
const me="云舟";
const sheets={...palaceCast({},me),[me]:{gender:"男",age:27}};
const wanted=(confirmed=true)=>openCase(emptyJusticeState(),{crime:"theft",round:1,masked:true,identityConfirmed:confirmed,suspectAlias:"黑衫客"}).state;
const enter=(room="")=>({op:"enter",venue:"palace",room});
function act(ext:any,body:any=enter()){
  const {patch}=visitAction(ext,me,sheets,body,3,.999,[]);
  return parseExtensions(JSON.parse(JSON.stringify({...ext,...patch})));
}
describe("皇城外朝通行",()=>{
  it("明说不乔装而翻墙，不能算假扮",()=>{
    const gate=walkTo({justice:wanted(),clock:{day:1,period:3}},townDestination("我站在承明门外",undefined),me,sheets,[]);
    expect(gate.townVisit.venue).toBe("justice");
    expect(gate.justice.cases[0].status).toBe("custody");
    const plain=act({});
    expect(()=>act(plain,{op:"palaceTry",approach:"sneak",room:"garden",plan:"我不假扮太监，改走西角门，趁换防翻墙进去"})).not.toThrow(/穿齐|穿戴/);
  });
  it.each(["我站在承明门外","我走到皇城门外","我走到皇宫门前","我走到宫门口"])("门外不会自动入城 %s",text=>{
    const next=walkTo({},townDestination(text,undefined));
    expect([next.townVisit.venue,next.townVisit.room]).toEqual(["palace",""]);
  });
  it.each([0,3])("无通缉直接进外朝，通政司可去，禁止直达御前、诏狱及私室 %i",period=>{
    const ext=act({clock:{day:1,period}});
    const view=visitView(ext,me,sheets);
    expect(view.v.room).toBe("court");
    expect(view.v.step).toBe(0);
    expect(view.palace?.allowed).toEqual(["court","archive","training"]);
    expect(act(ext,enter("archive")).townVisit?.room).toBe("archive");
    for(const room of ["throne","gaol","garden","orchid"])expect(()=>act(ext,enter(room))).toThrow(/宫门/);
    expect(walkTo({clock:ext.clock},townDestination("我走进皇宫",undefined)).townVisit.room).toBe("court");
  });
  it("线索、面具或未确认悬赏不能代替本人通缉",()=>{
    const law=wanted(false);expect(law.bounty).toBeGreaterThan(0);
    expect(act({justice:law}).townVisit?.room).toBe("court");
    expect(act({justice:{...emptyJusticeState(),wanted:"noticed",masked:true}}).townVisit?.room).toBe("court");
  });
  it("实名悬赏、逃犯、旧档通缉直接押往公堂，蒙面和同日旧签无效；无差遣不可白领巡签",()=>{
    const current=act({});
    expect(()=>act(current,{op:"palaceDuty"})).toThrow(/差遣|凭|资格/);
    const law=wanted();
    for(const justice of [law,setCaseStatus(law,law.cases[0].id,"escaped",2),{...emptyJusticeState(),wanted:"hunted"}]){
      const blocked={...current,justice};
      expect(visitView(blocked,me,sheets).palace?.allowed).toEqual([]);
      expect(visitView(blocked,me,sheets).v.room).toBe("");
      const arrested=act(blocked,enter("court"));
      expect(arrested.townVisit?.venue).toBe("justice");
      expect(arrested.townVisit?.room).toBe("court");
      const walked=walkTo(blocked,townDestination("我走进外朝",blocked.townVisit),me,sheets,[]);
      expect(walked.townVisit.venue).toBe("justice");
      expect(walked.townVisit.room).toBe("court");
    }
    const released={...current,justice:setCaseStatus(law,law.cases[0].id,"pardoned",2)};
    expect(act({...released,townVisit:undefined}).townVisit?.room).toBe("court");
  });
  it.each(["装成太监","装作亲卫","假冒内侍","我易容成太监跟进宫去","假扮宫门值守处轮换的那名亲卫","假扮太监","扮作亲卫","借一件衣裳冒充内侍","身着亲卫制服"])("空手不能口述假扮进内苑 %s",plan=>{
    const plain=act({});
    expect(()=>act(plain,{op:"palaceTry",approach:"scheme",room:"garden",plan})).toThrow(/穿齐|穿戴/);
  });
});

