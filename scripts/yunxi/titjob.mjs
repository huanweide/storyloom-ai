// V5 烘焙器的乳交适配。V4.7 原动作负责重心、膝脚支撑与双手 IK。
// 所有形变都放在姿态专用的几何副本上，下一场仍使用母版。
import { MathUtils, Vector3 } from "three";

const profiles = new WeakMap();
function prepare(body) {
  const geometry = body.geometry.clone();
  const position = geometry.attributes.position;
  const tips = [[], []];
  const smooth = MathUtils.smoothstep;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const radius = Math.hypot(Math.abs(x) - .058, y - 1.172);
    if (radius >= .087 || z < .075) continue;
    if (radius < .0035 && z > .145) tips[Number(x > 0)].push(i);
    // 预压乳房外侧，保留中央沟槽与胸壁，避免顶点越过中线。
    const weight = smooth(z, .08, .139) * (1 - smooth(radius, .02, .087));
    const inward = .022 * smooth(Math.abs(x), .003, .058) * weight;
    position.setXYZ(i, x - Math.sign(x) * inward, y + .005 * weight, z + .008 * weight);
  }
  if (tips.some(side => !side.length)) throw Error("乳交母版缺少左右胸部标记");
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return { geometry, tips };
}

function landmarks(body, tips) {
  const sample = new Vector3();
  return tips.map(side => {
    const mean = new Vector3();
    for (const index of side) mean.add(body.getVertexPosition(index, sample));
    return mean.divideScalar(side.length).applyMatrix4(body.matrixWorld);
  });
}

export function chestScore({kneel, stand, face, rot}) {
  return {
    shot: 5,
    camera: [0, .833, -.084, .76, 1.29, .036],
    move(actor, partner, beat, contact, props) {
      const body = actor.body;
      const original = body.geometry;
      if (!profiles.has(original)) profiles.set(original, prepare(body));
      const profile = profiles.get(original);
      const {wave, breath, tremor} = beat;
      const lift = .184;
      actor.torso([0, .382 + lift + .045 * wave, -.225],
        rot(0, -.22 + .09 * wave), .1, .01 * breath, 0, -.17 - .1 * wave, .04 * breath);
      kneel(actor, 0, .173, .082, lift);
      actor.floor(lift);
      props.pad(actor, lift);

      // 从成对皮肤标记求胸部自己的坐标轴，不使用脊柱骨原点。
      body.geometry = profile.geometry;
      const tips = landmarks(body, profile.tips);
      body.geometry = original;
      const across = tips[1].clone().sub(tips[0]).normalize();
      const up = new Vector3(0, 1, 0).applyQuaternion(actor.upperQ);
      const forward = new Vector3().crossVectors(across, up).normalize();
      up.crossVectors(forward, across).normalize();
      const center = tips[0].clone().lerp(tips[1], .5).addScaledVector(forward, -.012);
      const direction = up.clone().addScaledVector(forward, -.31).normalize();
      const inset = .116 - .043 * wave - .003 * tremor;
      partner.torso([0, .92, .09], rot(Math.PI, -.23), -.09 + .04 * wave, 0, 0, .57, .04 * breath);
      contact.align(actor, partner, center, direction, inset, "titjob");
      stand(partner, Math.PI, .244, 0, .043);
      for (const arm of actor.limbs) {
        const s = arm.s;
        const point = tips[Number(s > 0)].clone()
          .addScaledVector(across, s * .048).addScaledVector(up, -.027 + .006 * wave)
          .addScaledVector(forward, -.022);
        actor.reach(arm, point, new Vector3(s*.76,-.83,-.51),
          new Vector3(-s*.53,.91,.24), new Vector3(-s,0,-.31), .45);
      }
      for (const arm of partner.limbs) {
        const s = arm.s;
        // 掌根撑在自身髋侧，前臂从镜头和胸口之间退开。
        const point = partner.local(s * .16, .075, .043);
        partner.reach(arm, point, new Vector3(-s * .8, 0, .65),
          new Vector3(s * .13, -.87, -.48), new Vector3(s, 0, 0), .29);
      }
      face(actor,beat,.15*wave,.13,.13,.12);
      face(partner,beat,.04*wave,.13,.094,.14);
    },
    geometry(body) {
      return profiles.get(body.geometry).geometry;
    },
  };
}
