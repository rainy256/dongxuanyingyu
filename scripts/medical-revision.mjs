import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { original } from "../src/import.js";
import { validate } from "../src/model.js";

// Each entry is an editorial change relative to the preserved source, never a change to old picks.
const edits = {
  "u1-A1": [
    "The ___ is a large lymphoid organ on the left side of the abdomen, below the diaphragm.",
    "脾是位于腹部左侧、膈肌下方的大型淋巴器官。",
    "指特定器官时使用定冠词 the。",
  ],
  "u1-A11": [
    "The ___ gland lies at the base of the brain.",
    "垂体位于脑底。",
    "pituitary gland 是垂体的完整名称。",
  ],
  "u1-A13": [
    null,
    "脑是位于颅骨内的中枢神经系统组成部分。",
    "brain 指整个脑，cerebrum 才专指大脑。",
  ],
  "u1-B1": [
    "In traditional Chinese medicine, qigong breathing exercises are said to help practitioners ___ or accumulate qi.",
    "按中医理论，气功呼吸练习有助于练习者积蓄气。",
    "accumulate 提示近义短语 store up。",
  ],
  "u1-B4": [
    "In traditional Chinese medicine, ___ is described as vital energy that flows through the body.",
    "在中医理论中，气被描述为在人体内运行的生命能量。",
    "本题考中医理论中的术语 qi。",
  ],
  "u1-B7": [
    null,
    "中国哲学用阴阳来表示宇宙中多种相对的属性。",
    "Chinese philosophy 指中国哲学；opposite 修饰 properties。",
  ],
  "u2-A2": [
    "Use the neutral verb meaning “influence”: time away from the office can ___ promotion prospects for better or worse.",
    "选用表示“影响”的中性动词：离开办公室一段时间可能使晋升前景变好或变差。",
    "affect 可指正面或负面影响；impair 只表示损害。",
  ],
  "u2-A3": [
    null,
    null,
    "contagious 拼作 c-o-n-t-a-g-i-o-u-s；socially 表明此处是比喻用法。",
    "contagious",
  ],
  "u2-A5": [
    "Pain is a ___ reported by a patient, whereas a measured fever is an observable sign.",
    "疼痛是患者报告的一种症状，而测得的发热是一项可观察的体征。",
    "symptom 指主观体验，sign 指可观察或测量的表现。",
  ],
  "u2-A7": [
    "People who ignore a friend's obvious suffering may fail to recognize that friend's ___.",
    "无视朋友明显痛苦的人，可能意识不到朋友所受的苦楚。",
    "distress 表示痛苦或苦恼。",
  ],
  "u2-A10": [
    "Choose the verb meaning “weaken or damage”: repeated exposure to loud noise can ___ hearing.",
    "选择意为“削弱或损害”的动词：反复暴露于强噪声可损害听力。",
    "impair 明确表示功能受损；affect 只表示受到影响。",
  ],
  "u2-B1": [
    "In later life she needed help walking because of physical ___.",
    "晚年，她因身体虚弱而需要别人帮助行走。",
    "in later life 指晚年，infirmity 在这里指虚弱。",
  ],
  "u2-B2": [
    "His anxiety became so severe that psychological ___ were necessary.",
    "他的焦虑变得十分严重，需要进行心理干预。",
    "复数谓语 were 与 interventions 一致。",
  ],
  "u2-B10": [
    "Some cases of hypospadias may ___ factors other than this mutation.",
    "部分尿道下裂病例可能归因于这一突变以外的因素。",
    "疾病可 be attributable to 某个因素；may 后用动词原形。",
  ],
  "u3-A5": [
    "Vertebrae contain cancellous bone surrounded by a thin layer of ___ bone.",
    "椎骨含有松质骨，外覆薄层密质骨。",
    "cancellous bone 与 compact bone 分别指松质骨与密质骨。",
  ],
  "u3-A7": [
    "A typical adult human ___ contains 206 bones.",
    "典型的成人骨骼由 206 块骨组成。",
    "206 是典型成人骨数，个体之间可有差异。",
  ],
  "u3-A10": [
    "___ is a mineral that helps give bones their strength.",
    "钙是有助于维持骨强度的一种矿物质。",
    "calcium 是参与骨矿化的矿物质。",
  ],
  "u3-A12": [
    "___ is the process of bone formation. In its endochondral form, bone replaces a cartilage model.",
    "骨化是骨的形成过程。在软骨内骨化中，骨逐步取代软骨模型。",
    "软骨内骨化与膜内骨化是两种不同的骨形成机制。",
  ],
  "u3-A13": [
    "The walls of the stomach and intestines contain ___ muscle that helps move food along.",
    "胃壁和肠壁含有帮助推动食物前行的平滑肌。",
    "消化道壁含平滑肌，其收缩有助于推动内容物。",
  ],
  "u3-B3": [
    "___ fractures around the proximal femur can make it difficult to regain independent walking.",
    "发生在股骨近端的髋部骨折可能使患者难以重新独立行走。",
    "股骨近端是髋部骨折的常见位置。",
  ],
  "u3-B4": [
    "Osteoporosis ___ bone strength and can increase the risk of fracture.",
    "骨质疏松症影响骨强度，并可增加骨折风险。",
    "主语为单数，动词用 affects。",
  ],
  "u3-B9": [
    "Some skeletal sites ___ fracture. DXA commonly measures bone mineral density at the lumbar spine and hip; the forearm is measured when indicated.",
    "有些骨骼部位易发生骨折。DXA 通常测量腰椎和髋部的骨密度，有指征时也测量前臂。",
    "are prone to 表示容易发生；lumbar spine 指腰椎。",
  ],
  "u4-A2": [
    "A rectal thermometer is placed in the ___.",
    "测量直肠温度时，将体温计置于直肠。",
    "rectal 是形容词，rectum 是器官名称。",
  ],
  "u4-A10": [
    "In this patient's small-intestinal biopsy, the finger-like projections called ___ were flattened.",
    "这名患者的小肠活检显示，称为绒毛的指状突起变平。",
    "villi 是 villus 的复数，指小肠黏膜绒毛。",
  ],
  "u4-A13": [
    "The kidneys remove metabolic waste from the blood for ___ in urine.",
    "肾脏从血液中清除代谢废物，使其随尿液排出。",
    "excretion 指机体排出代谢废物。",
  ],
  "u4-B2": [
    "After several hours of abdominal discomfort, a patient vomited blood and arrived in shock. The medical term for vomiting blood is ___.",
    "数小时腹部不适后，一名患者呕血，就诊时处于休克状态。呕血的医学术语是 hematemesis。",
    "hematemesis 指呕血；in shock 表示处于休克状态。",
  ],
  "u4-B4": [
    "The appendix is a narrow, worm-like ___ attached to the beginning of the large intestine.",
    "阑尾是连于大肠起始部的一条细窄、形似蠕虫的管状结构。",
    "large intestine 是大肠；tube 表示管状结构。",
  ],
  "u4-B9": [
    "When researchers study how platelets clump together, they measure platelet ___.",
    "研究人员通过测量血小板聚集来研究血小板如何聚成团。",
    "aggregation 指聚集，即血小板彼此黏附并成团。",
  ],
  "u4-B10": [
    "Diseases of the heart and blood vessels are called ___ diseases.",
    "心脏和血管的疾病统称为心血管疾病。",
    "cardiovascular 同时涉及心脏与血管。",
  ],
  "u5-A2": [
    "The word part cyt/o is ___.",
    "结合形式 cyt/o 表示细胞。",
    "cyt/o 是结合形式；-cyte 是表示细胞的后缀。",
  ],
  "u5-A10": [
    "The word part gastr- is ___.",
    "词根 gastr- 表示胃。",
    "gastr- 是词根；gastr/o 是结合形式；gastric 是形容词。",
  ],
  "u5-A11": [
    "The word part cardi/o is ___.",
    "结合形式 cardi/o 表示心脏。",
    "cardi/o 表示心脏；-cardia 用于描述心脏或心率的状况，如 tachycardia。",
  ],
};
export function revisedMedical() {
  const bank = original(
    fs.readFileSync(
      new URL("../source/original.html", import.meta.url),
      "utf8",
    ),
  );
  for (const c of bank.chapters)
    for (const q of c.questions) {
      const edit = edits[q.id];
      if (edit) {
        const [sentence, translation, explanation, answer] = edit;
        if (sentence) q.sentence = sentence;
        if (translation) q.translation = translation;
        q.explanation = explanation;
        if (answer) {
          q.previousAnswer = { value: q.answer, throughRevision: 1 };
          c.options[c.options.indexOf(q.answer)] = answer;
          q.answer = answer;
        }
      }
      q.sentence = q.sentence.replace(/^⚠️\s*/u, "");
    }
  validate(bank, true);
  return bank;
}
if (process.argv[1] === fileURLToPath(import.meta.url))
  console.log(JSON.stringify(revisedMedical(), null, 2));
