const objects: Record<string,string> = {
  person:"사람", bicycle:"자전거", car:"자동차", motorcycle:"오토바이", airplane:"비행기", bus:"버스", train:"기차", truck:"트럭", boat:"배",
  "traffic light":"신호등", "fire hydrant":"소화전", "stop sign":"정지 표지판", bench:"벤치", bird:"새", cat:"고양이", dog:"강아지",
  horse:"말", sheep:"양", cow:"소", elephant:"코끼리", bear:"곰", zebra:"얼룩말", giraffe:"기린", backpack:"배낭", umbrella:"우산",
  handbag:"가방", tie:"넥타이", suitcase:"여행 가방", frisbee:"원반", skis:"스키", snowboard:"스노보드", "sports ball":"공",
  kite:"연", "baseball bat":"야구 방망이", "baseball glove":"야구 글러브", skateboard:"스케이트보드", surfboard:"서핑보드",
  "tennis racket":"테니스 라켓", bottle:"병","wine glass":"와인잔", cup:"컵", fork:"포크", knife:"칼",spoon:"숟가락", bowl:"그릇",
  banana:"바나나", apple:"사과", sandwich:"샌드위치", orange:"오렌지", broccoli:"브로콜리", carrot:"당근", "hot dog":"핫도그",
  pizza:"피자", donut:"도넛", cake:"케이크", chair:"의자", couch:"소파","potted plant":"화분",bed:"침대","dining table":"식탁",
  tv:"텔레비전", laptop:"노트북", mouse:"마우스", remote:"리모컨",keyboard:"키보드","cell phone":"휴대폰", microwave:"전자레인지",
  oven:"오븐", toaster:"토스터", sink:"싱크대", refrigerator:"냉장고", book:"책", clock:"시계", vase:"꽃병", scissors:"가위",
  "teddy bear":"곰 인형", toothbrush:"칫솔",
};
// A narrow allowlist of scene classes from the existing 1000-class MobileNet
// head. A scene suggestion never converts into a named location or GPS edit.
const scenery: Record<number,string> = {
  926:"전골", 931:"베이글", 933:"치즈버거", 949:"딸기", 950:"오렌지", 967:"에스프레소", 928:"아이스크림", 937:"브로콜리", 948:"사과", 954:"바나나", 963:"피자",
  970:"산봉우리", 972:"절벽", 973:"산호초", 974:"간헐천", 975:"호숫가", 976:"곶", 977:"모래사장",
  978:"바닷가", 979:"계곡", 980:"화산", 984:"유채꽃", 985:"데이지",
};
export function visualHints(pixels: Uint8ClampedArray, detections: {class:string;score:number}[], scores:ArrayLike<number>) {
  const labels = new Set<string>();
  for (const hit of detections) if (hit.score >= .62 && Object.hasOwn(objects,hit.class)) labels.add(objects[hit.class]);
  let best = 0;
  for (let i=1;i<scores.length;i++) if (scores[i]>scores[best]) best=i;
  if (scores[best]>=.45 && scenery[best]) labels.add(scenery[best]);
  let light=0,red=0,blue=0,count=0;
  for(let i=0;i<pixels.length;i+=16) {
    if (pixels[i+3]<128) continue;
    light+=pixels[i]*.299+pixels[i+1]*.587+pixels[i+2]*.114;
    red+=pixels[i];blue+=pixels[i+2];count++;
  }
  const tone = [light/count>175?"밝은 빛":light/count<82?"어두운 빛":"",
    (red-blue)/count>28?"따뜻한 색감":(blue-red)/count>28?"푸른 색감":""].filter(Boolean);
  const subjects = [...labels].slice(0,5);
  const tags = [...subjects,...tone];
  const title = subjects.slice(0,2).join(" · ") || tone.join(" · ");
  const text = [subjects.length ? "사진에 보이는 모습 · "+subjects.join(", ") : "",tone.join(", ")].filter(Boolean).join("\n");
  return {title,text,tags:tags.join(", ")};
}
