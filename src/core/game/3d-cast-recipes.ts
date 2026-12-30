// V4.3 图册顺序。只登记外貌参数，绝不从套装推断穿戴或持有。
export const CAST_RECIPES = [
  { id: "female-01", gender: "female", look: {"hair":1,"hairColor":"#392733","skin":"#f6d9c8","eyes":"#46787e","jaw":-0.68,"gaze":0.62} },
  { id: "female-02", gender: "female", look: {"hair":2,"hairColor":"#1d2832","skin":"#eec6ab","eyes":"#87582d","jaw":0.77,"gaze":-0.72} },
  { id: "female-03", gender: "female", look: {"hair":3,"hairColor":"#8c4630","skin":"#bd805e","eyes":"#68906c","jaw":0.44,"gaze":0.51} },
  { id: "female-04", gender: "female", look: {"hair":4,"hairColor":"#50283d","skin":"#ffe1cc","eyes":"#834453","jaw":-0.94,"gaze":0.36} },
  { id: "female-05", gender: "female", look: {"hair":5,"hairColor":"#b8b6cf","skin":"#f2ded9","eyes":"#65639c","jaw":0.88,"gaze":-0.44} },
  { id: "female-06", gender: "female", look: {"hair":6,"hairColor":"#293954","skin":"#dba480","eyes":"#427d94","jaw":-0.15,"gaze":-0.92} },
  { id: "male-01", gender: "male", look: {"hairColor":"#312c29","skin":"#ecc2a7","coat":"#446451","trousers":"#40382d","boots":"#583e2b","maleHair":0} },
  { id: "male-02", gender: "male", look: {"hairColor":"#542e1f","skin":"#b77e5d","coat":"#914335","trousers":"#362a32","boots":"#322327","maleHair":1} },
  { id: "male-03", gender: "male", look: {"hairColor":"#1e2634","skin":"#f3cba9","coat":"#375583","trousers":"#333646","boots":"#59382a","maleHair":2} },
  { id: "male-04", gender: "male", look: {"hairColor":"#cdc6b6","skin":"#dba38a","coat":"#827a70","trousers":"#3d484c","boots":"#342932","maleHair":3} },
  { id: "male-05", gender: "male", look: {"hairColor":"#2d2435","skin":"#f7ceaf","coat":"#302e40","trousers":"#484353","boots":"#191e2c","maleHair":4} },
  { id: "male-06", gender: "male", look: {"hairColor":"#895439","skin":"#e4ab84","coat":"#c69767","trousers":"#4c5549","boots":"#5d382a","maleHair":5} },
] as const;
