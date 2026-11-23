/*
 * AI 行程路线图与每日安排模块
 * 根据当前目的地、同行人数、愿望清单与行程风格，生成可视化路线地图（哪里→哪里→哪里）与清晰的每日时间轴。
 */

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const CITY_SPOTS = {
  杭州: {
    hub: '西湖畔 · 集合入住',
    relaxed: [
      { day: 1, time: '14:30', name: '湖滨入住会合', area: '上城区', move: '各自抵达后集合', desc: '先放行李、喝杯茶，不用赶行程，等大家到齐再慢慢出门。', x: 110, y: 175, kind: 'hub' },
      { day: 1, time: '17:00', name: '杨公堤漫步看日落', area: '西湖西线', move: '打车约 15 分钟', desc: '避开断桥人潮，沿着林荫道散步看湖面落日。', x: 245, y: 120, kind: 'spot' },
      { day: 1, time: '19:00', name: '杭帮小馆晚餐', area: '南山路', move: '步行约 12 分钟', desc: '提前线上取号，点龙井虾仁、片儿川和东坡肉，边吃边聊。', x: 380, y: 205, kind: 'food' },
      { day: 2, time: '10:00', name: '灵隐寺与法喜寺', area: '西湖群山', move: '打车约 20 分钟', desc: '睡到自然醒再出发，山林清静好拍，中午顺路吃素面。', x: 520, y: 95, kind: 'spot' },
      { day: 2, time: '15:00', name: '梅家坞茶室歇脚', area: '龙井村一带', move: '打车约 18 分钟', desc: '在茶园边坐着发呆聊天，把下午最舒服的时间留给朋友。', x: 660, y: 180, kind: 'spot' },
      { day: 3, time: '11:00', name: '大马弄早午市 & 返程', area: '吴山广场', move: '打车约 20 分钟', desc: '买点现做酥饼和伴手礼，按各自航班/高铁时间从容返程。', x: 790, y: 125, kind: 'end' }
    ],
    classic: [
      { day: 1, time: '14:00', name: '酒店会合出发', area: '湖滨商圈', move: '各自抵达集合', desc: '放下行李轻装上阵，统一从西湖东岸开始第一站。', x: 110, y: 170, kind: 'hub' },
      { day: 1, time: '15:30', name: '西湖摇橹船登三潭印月', area: '西湖景区', move: '步行约 8 分钟', desc: '乘船看湖心风光，经典机位一次打卡不绕路。', x: 255, y: 105, kind: 'spot' },
      { day: 1, time: '18:30', name: '河坊街与南宋御街', area: '吴山片区', move: '打车约 12 分钟', desc: '逛灯火夜市、吃定胜糕和葱包桧，感受老城烟火气。', x: 390, y: 205, kind: 'food' },
      { day: 2, time: '09:30', name: '灵隐飞来峰景区', area: '西湖西侧', move: '打车约 22 分钟', desc: '上午逛完飞来峰石刻与灵隐寺，节奏充实但不赶。', x: 525, y: 90, kind: 'spot' },
      { day: 2, time: '14:30', name: '中国茶叶博物馆 & 龙井村', area: '双峰村', move: '打车约 15 分钟', desc: '看梯田茶园全景，体验现炒绿茶与山间咖啡。', x: 665, y: 185, kind: 'spot' },
      { day: 3, time: '10:30', name: '小河直街散步 & 返程', area: '大运河畔', move: '打车约 25 分钟', desc: '水乡老街拍照吃午饭，下午按各自班次前往机场/车站。', x: 790, y: 115, kind: 'end' }
    ],
    foodie: [
      { day: 1, time: '14:30', name: '市中心入住会合', area: '凤起路', move: '各自抵达集合', desc: '选在地铁与美食圈核心，出门步行就能开启吃喝路线。', x: 110, y: 175, kind: 'hub' },
      { day: 1, time: '16:00', name: '中山北路咖啡甜品', area: '武林片区', move: '步行约 10 分钟', desc: '先用一杯特调和桂花甜品开胃，顺便确认晚上菜单。', x: 250, y: 110, kind: 'food' },
      { day: 1, time: '18:30', name: '老字号杭帮菜聚餐', area: '湖滨周边', move: '打车约 10 分钟', desc: '醋鱼、醉蟹、油爆虾与鲜肉烧卖齐上桌，大家一起点最划算。', x: 395, y: 200, kind: 'food' },
      { day: 2, time: '10:30', name: '大马弄 & 察院前巷早午餐', area: '老城南', move: '打车约 15 分钟', desc: '葱包桧、酥鱼、拌川一路边走边吃，本地人最爱的烟火味。', x: 530, y: 100, kind: 'food' },
      { day: 2, time: '15:00', name: '西湖边茶馆消食看景', area: '北山街', move: '打车约 15 分钟', desc: '吃饱后沿湖散步消食，找家临湖茶馆坐到傍晚。', x: 665, y: 185, kind: 'spot' },
      { day: 3, time: '11:00', name: '文三路/嘉里中心简餐 & 返程', area: '市中心', move: '地铁约 15 分钟', desc: '打包伴手礼，轻松吃顿面条后各自出发回程。', x: 790, y: 125, kind: 'end' }
    ]
  },
  上海: {
    hub: '静安/徐汇 · 集合入住',
    relaxed: [
      { day: 1, time: '14:30', name: '市区酒店会合', area: '静安寺周边', move: '各自抵达集合', desc: '放下行李，先在周边咖啡馆碰头聊两句。', x: 110, y: 175, kind: 'hub' },
      { day: 1, time: '16:30', name: '安福路—武康路慢逛', area: '徐汇衡复', move: '打车约 12 分钟', desc: '梧桐树下逛买手店、看老洋房，拍照节奏很舒服。', x: 260, y: 115, kind: 'spot' },
      { day: 1, time: '19:00', name: '本帮小馆聚餐', area: '巨鹿路', move: '步行约 15 分钟', desc: '点红烧肉、响油鳝丝和酒香草头，氛围热闹。', x: 400, y: 205, kind: 'food' },
      { day: 2, time: '10:30', name: '西岸美术馆看展', area: '徐汇滨江', move: '打车约 20 分钟', desc: '上午看展人少清静，顺路在江边吹风散步。', x: 540, y: 95, kind: 'spot' },
      { day: 2, time: '16:00', name: '愚园路下午茶', area: '长宁区', move: '打车约 20 分钟', desc: '找家安静的院子喝茶聊天，不赶景点。', x: 675, y: 180, kind: 'food' },
      { day: 3, time: '11:00', name: '外滩源早午餐 & 返程', area: '黄浦区', move: '打车约 18 分钟', desc: '逛完历史建筑群吃顿早午餐，从容前往机场/车站。', x: 790, y: 120, kind: 'end' }
    ]
  },
  成都: {
    hub: '春熙路/太古里 · 集合入住',
    relaxed: [
      { day: 1, time: '14:30', name: '市区入住会合', area: '锦江区', move: '各自抵达集合', desc: '放好行李，直奔老街喝第一杯盖碗茶。', x: 110, y: 175, kind: 'hub' },
      { day: 1, time: '16:30', name: '人民公园鹤鸣茶社', area: '青羊区', move: '地铁约 15 分钟', desc: '晒太阳、喝茶、掏耳朵，立刻切换成成都慢节奏。', x: 260, y: 115, kind: 'spot' },
      { day: 1, time: '19:00', name: '社区老火锅聚餐', area: '奎星楼/玉林', move: '打车约 12 分钟', desc: '点鸳鸯锅照顾所有人辣度，毛肚黄喉一次吃爽。', x: 405, y: 205, kind: 'food' },
      { day: 2, time: '09:30', name: '大熊猫繁育研究基地', area: '成华区', move: '打车约 25 分钟', desc: '上午熊猫最活跃，看完回市区慢慢吃午饭。', x: 540, y: 95, kind: 'spot' },
      { day: 2, time: '15:30', name: '东郊记忆 & 玉林路漫步', area: '成华/武侯', move: '打车约 20 分钟', desc: '逛文创园区和独立小店，傍晚听听街头音乐。', x: 675, y: 180, kind: 'spot' },
      { day: 3, time: '11:00', name: '锦里/宽窄买手信 & 返程', area: '市中心', move: '打车约 15 分钟', desc: '吃完甜水面和蛋烘糕，按各自班次轻松返程。', x: 790, y: 120, kind: 'end' }
    ]
  },
  厦门: {
    hub: '中山路/沙坡尾 · 集合入住',
    relaxed: [
      { day: 1, time: '14:30', name: '海边民宿/酒店会合', area: '思明区', move: '各自抵达集合', desc: '放下行李换轻便鞋，准备去海边吹风。', x: 110, y: 175, kind: 'hub' },
      { day: 1, time: '16:30', name: '沙坡尾艺术西区 & 看日落', area: '演武大桥旁', move: '打车约 10 分钟', desc: '逛避风坞创意小店，在观景平台看海上晚霞。', x: 260, y: 115, kind: 'spot' },
      { day: 1, time: '19:00', name: '八市海鲜大排档', area: '开禾路', move: '打车约 12 分钟', desc: '现挑海鲜加工，再配沙茶面和五香卷。', x: 405, y: 205, kind: 'food' },
      { day: 2, time: '10:00', name: '鼓浪屿漫步半日', area: '轮渡码头出发', move: '轮渡约 20 分钟', desc: '避开主街钻小巷听琴声，看红砖老别墅。', x: 540, y: 95, kind: 'spot' },
      { day: 2, time: '16:00', name: '环岛路骑行吹海风', area: '黄厝海滩', move: '打车约 18 分钟', desc: '沿海岸线骑车停停拍拍，把最惬意的时间留给大海。', x: 675, y: 180, kind: 'spot' },
      { day: 3, time: '11:00', name: '植物园/山海步道 & 返程', area: '思明区', move: '打车约 15 分钟', desc: '轻松走一段步道，吃顿姜母鸭后各自返程。', x: 790, y: 120, kind: 'end' }
    ]
  }
};

const STYLES = [
  ['relaxed', '松弛慢逛', '不早起、留白充足，把时间留给聊天和散步'],
  ['classic', '经典打卡', '顺路串联地标与人文景观，省心不绕远'],
  ['foodie', '吃喝探店', '以地道馆子、早市和咖啡茶馆为主线']
];

function genericStops(city, style) {
  const modeDesc = style === 'foodie'
    ? ['老城美食街区开吃', '地道人气馆子聚餐', '早市特色小吃探店', '本地茶咖馆歇脚']
    : style === 'classic'
      ? ['核心地标全景打卡', '人气夜市与老街晚餐', '必去经典景区深度逛', '文化街区拍照散步']
      : ['慢逛特色老街看日落', '口碑小馆轻松聚餐', '睡到自然醒逛核心风景', '选家舒服的茶咖发呆'];
  return [
    { day: 1, time: '14:30', name: `${city}市区入住会合`, area: '核心商圈', move: '各自抵达后集合', desc: `大家从不同城市到达${city}，先放行李休整再一起出发。`, x: 110, y: 175, kind: 'hub' },
    { day: 1, time: '16:30', name: `${city}${modeDesc[0]}`, area: `${city}市区`, move: '打车约 15 分钟', desc: '第一站不赶路，先感受这座城市的氛围。', x: 255, y: 115, kind: 'spot' },
    { day: 1, time: '19:00', name: `${city}${modeDesc[1]}`, area: '热门美食区', move: '步行或打车 10 分钟', desc: '人多点菜最划算，把大家都想吃的特色菜一次安排上。', x: 400, y: 205, kind: 'food' },
    { day: 2, time: '10:00', name: `${city}${modeDesc[2]}`, area: '核心片区', move: '打车约 20 分钟', desc: '把精力最充沛的第二天上午留给最期待的行程。', x: 540, y: 95, kind: 'spot' },
    { day: 2, time: '15:30', name: `${city}${modeDesc[3]}`, area: '特色街区', move: '打车约 15 分钟', desc: '下午留出自由时间聊天拍照，不把行程排太满。', x: 675, y: 185, kind: 'spot' },
    { day: 3, time: '11:00', name: `${city}早午餐 & 各自返程`, area: '交通枢纽沿线', move: '按班次提前出发', desc: '顺路买点伴手礼，按各自航班或车次从容返程。', x: 790, y: 120, kind: 'end' }
  ];
}

function buildStops(room, style) {
  const city = room?.destination || '杭州';
  const preset = CITY_SPOTS[city];
  const base = preset ? (preset[style] || preset.relaxed).map(s => ({ ...s })) : genericStops(city, style);

  // 将大家确认的「必去/想去」愿望智能融入路线节点
  const wishes = [
    ...(room?.ideas || [])
      .filter(i => !Object.values(i.votes || {}).includes('avoid'))
      .map(i => ({ title: i.title, must: Object.values(i.votes || {}).includes('must') })),
    ...(room?.members || [])
      .filter(m => m.confirmed)
      .flatMap(m => [
        ...(m.profile?.musts || []).map(t => ({ title: t, must: true })),
        ...(m.profile?.likes || []).map(t => ({ title: t, must: false }))
      ])
  ];
  const uniqueWishes = [];
  for (const w of wishes) {
    if (w.title && !uniqueWishes.some(x => x.title === w.title)) uniqueWishes.push(w);
  }
  uniqueWishes.sort((a, b) => Number(b.must) - Number(a.must));

  // 如果用户有自己的愿望，把前两个没有出现在默认路线里的愿望替换/标注到第 2、4 站
  const slots = [1, 3, 4];
  let slotIdx = 0;
  for (const w of uniqueWishes) {
    if (base.some(s => s.name.includes(w.title) || w.title.includes(s.name))) {
      const hit = base.find(s => s.name.includes(w.title) || w.title.includes(s.name));
      if (hit) hit.wishTag = w.must ? '必去愿望' : '大家想去';
      continue;
    }
    if (slotIdx < slots.length) {
      const target = base[slots[slotIdx++]];
      target.name = w.title;
      target.desc = w.must ? '大家一致标记为必去的核心站，AI 已优先排在顺路时段。' : '根据大家的共同偏好加入这条路线，顺路不折返。';
      target.wishTag = w.must ? '必去愿望' : '大家想去';
    }
  }
  return base;
}

function buildRoutePath(stops) {
  if (!stops.length) return '';
  let d = `M ${stops[0].x} ${stops[0].y}`;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i];
    const cx = Math.round((a.x + b.x) / 2);
    d += ` C ${cx} ${a.y}, ${cx} ${b.y}, ${b.x} ${b.y}`;
  }
  return d;
}

export function getStops(room, style = 'relaxed') {
  return buildStops(room, style);
}

export function summarizeDays(room) {
  const stops = buildStops(room, 'relaxed');
  const titles = { 1: '抵达会合', 2: '核心游玩', 3: '轻松返程' };
  return [1, 2, 3].map(dayNum => {
    const items = stops.filter(s => s.day === dayNum);
    const names = items.map(s => s.name.replace(/市区入住会合|酒店会合|入住会合|& 各自返程|& 返程/g, '').trim()).filter(Boolean);
    const detail = names.length ? names.slice(0, 2).join(' · ') : (items[0]?.name || '');
    return { dayNum, heading: items[0]?.area || titles[dayNum], detail: detail || titles[dayNum] };
  });
}

export function quickWishesFor(city) {
  const presets = {
    成都: ['人民公园喝茶', '社区老火锅', '大熊猫基地', '玉林路漫步', '东郊记忆', '宽窄巷子'],
    杭州: ['西湖摇橹船', '灵隐寺祈福', '龙井村喝茶', '杭帮菜聚餐', '杨公堤日落', '小河直街'],
    上海: ['安福路武康路', '西岸美术馆', '本帮菜小馆', '外滩源散步', '愚园路下午茶', '苏州河夜游'],
    厦门: ['鼓浪屿漫步', '沙坡尾日落', '八市海鲜', '环岛路骑行', '山海健康步道', '植物园拍照']
  };
  return presets[city] || [`${city}地标打卡`, `${city}地道老馆子`, `${city}特色老街`, `${city}日落机位`, `${city}本地茶咖`, `${city}夜市小吃`];
}

export function renderAiItinerary(room, style = 'relaxed', activeIndex = 0) {
  const city = room?.destination || '杭州';
  const stops = buildStops(room, style);
  const safeIdx = Math.max(0, Math.min(activeIndex, stops.length - 1));
  const active = stops[safeIdx];
  const pathD = buildRoutePath(stops);
  const currentStyle = STYLES.find(s => s[0] === style) || STYLES[0];

  const days = [1, 2, 3].map(dayNum => ({
    dayNum,
    title: dayNum === 1 ? '第一天 · 抵达与会合' : dayNum === 2 ? '第二天 · 一起玩的核心日' : '第三天 · 轻松收尾与返程',
    items: stops.map((s, idx) => ({ ...s, idx })).filter(s => s.day === dayNum)
  })).filter(d => d.items.length);

  return `
  <section class="panel ai-route-panel" aria-labelledby="ai-route-title">
    <div class="ai-route-header">
      <h2 id="ai-route-title">${esc(city)} ${days.length} 日路线</h2>
      <div class="ai-style-tabs" role="tablist" aria-label="切换行程风格">
        ${STYLES.map(([key, label]) => `<button type="button" role="tab" aria-selected="${key === style}" data-action="ai-style:${key}" class="${key === style ? 'selected' : ''}">${label}</button>`).join('')}
      </div>
    </div>

    <div class="ai-map-card">
      <div class="ai-map-legend">
        <span><i class="legend-dot hub"></i>会合</span>
        <span><i class="legend-dot spot"></i>景点</span>
        <span><i class="legend-dot food"></i>吃喝</span>
        <span><i class="legend-dot end"></i>返程</span>
      </div>
      <div class="ai-map-canvas">
        <svg viewBox="0 0 900 280" role="img" aria-label="${esc(city)}多日行程路线地图">
          <defs>
            <pattern id="ai-map-grid" width="32" height="32" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.2" fill="rgba(22,41,54,0.12)"/>
            </pattern>
          </defs>
          <rect width="900" height="280" rx="12" fill="#f7fafc"/>
          <rect width="900" height="280" rx="12" fill="url(#ai-map-grid)"/>
          <!-- Route line -->
          <path d="${pathD}" fill="none" stroke="rgba(45,82,212,0.22)" stroke-width="6" stroke-linecap="round"/>
          <path d="${pathD}" fill="none" stroke="#2d52d4" stroke-width="2.5" stroke-dasharray="6 6" stroke-linecap="round"/>
          ${stops.map((s, i) => {
            const isSel = i === safeIdx;
            const color = s.kind === 'hub' ? '#15756a' : s.kind === 'food' ? '#a8562a' : s.kind === 'end' ? '#485e6e' : '#2d52d4';
            const labelY = s.y > 165 ? s.y + 38 : s.y - 26;
            const dayY = s.y > 165 ? s.y + 56 : s.y - 44;
            return `
              <g class="ai-map-node ${isSel ? 'is-active' : ''}" data-action="ai-stop:${i}" role="button" tabindex="0" aria-label="第${i + 1}站：${esc(s.name)}">
                <circle cx="${s.x}" cy="${s.y}" r="${isSel ? 16 : 13}" fill="${isSel ? color : '#ffffff'}" stroke="${color}" stroke-width="2.5"/>
                <text x="${s.x}" y="${s.y + 5}" text-anchor="middle" font-size="12" font-weight="600" fill="${isSel ? '#ffffff' : color}" font-family="ui-monospace,SFMono-Regular,monospace">0${i + 1}</text>
                <text x="${s.x}" y="${dayY}" text-anchor="middle" font-size="11" font-weight="500" fill="#647988">Day ${s.day} · ${esc(s.time)}</text>
                <text x="${s.x}" y="${labelY}" text-anchor="middle" font-size="13" font-weight="${isSel ? '600' : '500'}" fill="#162936">${esc(s.name.length > 10 ? s.name.slice(0, 10) + '…' : s.name)}</text>
              </g>`;
          }).join('')}
        </svg>
      </div>
      <div class="ai-map-focus">
        <div class="ai-map-focus-badge">0${safeIdx + 1} · Day ${active.day} ${esc(active.time)}</div>
        <div class="ai-map-focus-body">
          <strong>${esc(active.name)}</strong>
          <span>${esc(active.area)} · ${esc(active.move)}</span>
        </div>
        ${active.wishTag ? `<span class="pill good">${esc(active.wishTag)}</span>` : ''}
      </div>
    </div>

    <div class="ai-days-grid">
      ${days.map(day => `
        <article class="ai-day-card">
          <header class="ai-day-head">
            <span class="ai-day-num">Day 0${day.dayNum}</span>
            <h3>${esc(day.title.split(' · ')[1])}</h3>
          </header>
          <ol class="ai-day-stops">
            ${day.items.map(item => `
              <li>
                <button type="button" data-action="ai-stop:${item.idx}" class="ai-stop-btn ${item.idx === safeIdx ? 'is-active' : ''}">
                  <span class="ai-stop-time">${esc(item.time)}</span>
                  <div class="ai-stop-info">
                    <strong>${esc(item.name)}${item.wishTag ? ` <em class="ai-wish-tag">${esc(item.wishTag)}</em>` : ''}</strong>
                    <small>${esc(item.area)} · ${esc(item.move)}</small>
                  </div>
                </button>
              </li>
            `).join('')}
          </ol>
        </article>
      `).join('')}
    </div>
  </section>`;
}
