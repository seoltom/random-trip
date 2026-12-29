// 추첨 후보. 비용은 1인 기준 만원 단위의 대략적인 추정치다.
// [이름, 국가, 권역, 위도, 경도, 왕복 교통비, 하루 최소 경비, 최소 일수, 태그]
const rows = [
  ['강릉', '한국', 'domestic', 37.7519, 128.8761, 6, 6, 1, 'nature food cafe relax'],
  ['속초', '한국', 'domestic', 38.2070, 128.5918, 5, 6, 1, 'nature food activity'],
  ['양양', '한국', 'domestic', 38.0754, 128.6189, 5, 7, 1, 'nature activity relax cafe'],
  ['평창', '한국', 'domestic', 37.3705, 128.3900, 5, 7, 1, 'nature activity relax'],
  ['정선', '한국', 'domestic', 37.3807, 128.6608, 5, 6, 1, 'nature activity history'],
  ['춘천', '한국', 'domestic', 37.8813, 127.7300, 3, 5, 1, 'nature food activity cafe'],
  ['영월', '한국', 'domestic', 37.1837, 128.4617, 5, 5, 1, 'nature history'],
  ['가평', '한국', 'domestic', 37.8315, 127.5095, 3, 6, 1, 'nature activity relax'],
  ['강화도', '한국', 'domestic', 37.7469, 126.4878, 2, 5, 1, 'nature history cafe'],
  ['파주', '한국', 'domestic', 37.7600, 126.7800, 2, 5, 1, 'history cafe art shopping'],
  ['수원', '한국', 'domestic', 37.2636, 127.0286, 2, 5, 1, 'history food cafe'],
  ['인천', '한국', 'domestic', 37.4563, 126.7052, 2, 5, 1, 'food history night'],
  ['서울', '한국', 'domestic', 37.5665, 126.9780, 6, 7, 1, 'history food shopping night cafe art'],
  ['단양', '한국', 'domestic', 36.9845, 128.3655, 5, 5, 1, 'nature activity'],
  ['제천', '한국', 'domestic', 37.1326, 128.1910, 4, 5, 1, 'nature relax food'],
  ['청주', '한국', 'domestic', 36.6424, 127.4890, 3, 5, 1, 'history cafe art'],
  ['공주', '한국', 'domestic', 36.4466, 127.1190, 4, 5, 1, 'history cafe'],
  ['부여', '한국', 'domestic', 36.2757, 126.9098, 4, 5, 1, 'history nature'],
  ['태안', '한국', 'domestic', 36.7456, 126.2980, 4, 6, 1, 'nature relax food'],
  ['대전', '한국', 'domestic', 36.3504, 127.3845, 5, 5, 1, 'food cafe art'],
  ['전주', '한국', 'domestic', 35.8242, 127.1480, 6, 6, 1, 'history food cafe'],
  ['군산', '한국', 'domestic', 35.9677, 126.7366, 5, 5, 1, 'history food cafe'],
  ['남원', '한국', 'domestic', 35.4164, 127.3904, 7, 5, 1, 'history nature'],
  ['무주', '한국', 'domestic', 36.0068, 127.6608, 6, 6, 1, 'nature activity'],
  ['여수', '한국', 'domestic', 34.7604, 127.6622, 9, 7, 2, 'nature food night'],
  ['순천', '한국', 'domestic', 34.9506, 127.4872, 9, 6, 1, 'nature history food'],
  ['담양', '한국', 'domestic', 35.3212, 126.9882, 7, 5, 1, 'nature food relax'],
  ['목포', '한국', 'domestic', 34.8118, 126.3922, 9, 6, 1, 'food history night'],
  ['광주', '한국', 'domestic', 35.1595, 126.8526, 8, 5, 1, 'food art history'],
  ['보성', '한국', 'domestic', 34.7715, 127.0800, 9, 5, 1, 'nature relax'],
  ['완도', '한국', 'domestic', 34.3111, 126.7550, 10, 6, 2, 'nature food relax'],
  ['경주', '한국', 'domestic', 35.8562, 129.2247, 9, 6, 1, 'history night cafe'],
  ['안동', '한국', 'domestic', 36.5684, 128.7294, 6, 5, 1, 'history food'],
  ['포항', '한국', 'domestic', 36.0190, 129.3435, 9, 6, 1, 'nature food'],
  ['울진', '한국', 'domestic', 36.9930, 129.4004, 8, 6, 2, 'nature relax food'],
  ['대구', '한국', 'domestic', 35.8714, 128.6014, 8, 5, 1, 'food shopping cafe'],
  ['부산', '한국', 'domestic', 35.1796, 129.0756, 11, 7, 1, 'food night nature shopping cafe'],
  ['통영', '한국', 'domestic', 34.8544, 128.4332, 8, 6, 1, 'nature food art'],
  ['거제', '한국', 'domestic', 34.8806, 128.6211, 9, 7, 2, 'nature relax activity'],
  ['남해', '한국', 'domestic', 34.8377, 127.8924, 9, 6, 2, 'nature relax cafe'],
  ['하동', '한국', 'domestic', 35.0672, 127.7514, 8, 5, 1, 'nature relax cafe'],
  ['제주시', '한국', 'domestic', 33.4996, 126.5312, 14, 8, 2, 'nature food cafe activity'],
  ['서귀포', '한국', 'domestic', 33.2541, 126.5601, 14, 8, 2, 'nature relax activity food'],
  ['울릉도', '한국', 'domestic', 37.4845, 130.9057, 20, 9, 3, 'nature activity'],

  ['도쿄', '일본', 'japan', 35.6762, 139.6503, 35, 13, 3, 'food shopping night art'],
  ['오사카', '일본', 'japan', 34.6937, 135.5023, 28, 12, 2, 'food shopping night'],
  ['교토', '일본', 'japan', 35.0116, 135.7681, 30, 12, 2, 'history food cafe nature'],
  ['후쿠오카', '일본', 'japan', 33.5904, 130.4017, 22, 11, 2, 'food shopping relax'],
  ['삿포로', '일본', 'japan', 43.0618, 141.3545, 38, 12, 3, 'nature food activity'],
  ['오키나와', '일본', 'japan', 26.2124, 127.6809, 32, 12, 3, 'nature relax activity'],
  ['가나자와', '일본', 'japan', 36.5613, 136.6562, 38, 12, 3, 'history art food'],
  ['다카마쓰', '일본', 'japan', 34.3428, 134.0466, 27, 11, 2, 'art food nature'],
  ['마쓰야마', '일본', 'japan', 33.8392, 132.7657, 26, 11, 2, 'relax history'],
  ['나가사키', '일본', 'japan', 32.7503, 129.8777, 28, 11, 2, 'history night food'],

  ['타이베이', '대만', 'eastasia', 25.0330, 121.5654, 32, 10, 3, 'food night shopping'],
  ['타이난', '대만', 'eastasia', 22.9999, 120.2270, 34, 8, 3, 'food history cafe'],
  ['가오슝', '대만', 'eastasia', 22.6273, 120.3014, 32, 8, 3, 'food night art'],
  ['홍콩', '홍콩', 'eastasia', 22.3193, 114.1694, 35, 15, 3, 'food shopping night'],
  ['마카오', '마카오', 'eastasia', 22.1987, 113.5439, 32, 14, 2, 'history night food'],
  ['상하이', '중국', 'eastasia', 31.2304, 121.4737, 32, 11, 3, 'night shopping food art'],
  ['칭다오', '중국', 'eastasia', 36.0671, 120.3826, 24, 9, 2, 'food nature history'],
  ['울란바토르', '몽골', 'eastasia', 47.8864, 106.9057, 45, 12, 4, 'nature activity'],

  ['방콕', '태국', 'southeast', 13.7563, 100.5018, 42, 9, 3, 'food night shopping history'],
  ['치앙마이', '태국', 'southeast', 18.7883, 98.9853, 48, 7, 4, 'nature cafe relax history'],
  ['푸껫', '태국', 'southeast', 7.8804, 98.3923, 52, 11, 4, 'relax nature activity'],
  ['다낭', '베트남', 'southeast', 16.0544, 108.2022, 35, 8, 3, 'relax nature food'],
  ['하노이', '베트남', 'southeast', 21.0278, 105.8342, 36, 7, 3, 'food history cafe'],
  ['호찌민', '베트남', 'southeast', 10.8231, 106.6297, 38, 7, 3, 'food night cafe history'],
  ['달랏', '베트남', 'southeast', 11.9404, 108.4583, 38, 7, 3, 'nature cafe activity'],
  ['세부', '필리핀', 'southeast', 10.3157, 123.8854, 35, 10, 3, 'activity relax nature'],
  ['싱가포르', '싱가포르', 'southeast', 1.3521, 103.8198, 50, 17, 3, 'night shopping food art'],
  ['쿠알라룸푸르', '말레이시아', 'southeast', 3.1390, 101.6869, 45, 9, 3, 'food shopping night'],
  ['페낭', '말레이시아', 'southeast', 5.4141, 100.3288, 52, 8, 4, 'food history art'],
  ['발리 우붓', '인도네시아', 'southeast', -8.5069, 115.2625, 65, 10, 5, 'relax nature activity cafe'],
  ['루앙프라방', '라오스', 'southeast', 19.8833, 102.1347, 55, 7, 4, 'relax history nature'],

  ['파리', '프랑스', 'europe', 48.8566, 2.3522, 110, 20, 5, 'art food history shopping'],
  ['로마', '이탈리아', 'europe', 41.9028, 12.4964, 105, 18, 5, 'history food art'],
  ['피렌체', '이탈리아', 'europe', 43.7696, 11.2558, 115, 18, 5, 'art history food'],
  ['바르셀로나', '스페인', 'europe', 41.3874, 2.1686, 110, 17, 5, 'art food night'],
  ['세비야', '스페인', 'europe', 37.3891, -5.9845, 120, 15, 5, 'history food night'],
  ['리스본', '포르투갈', 'europe', 38.7223, -9.1393, 120, 15, 5, 'food night history cafe'],
  ['포르투', '포르투갈', 'europe', 41.1579, -8.6291, 120, 14, 5, 'food cafe history'],
  ['프라하', '체코', 'europe', 50.0755, 14.4378, 105, 14, 5, 'history night'],
  ['부다페스트', '헝가리', 'europe', 47.4979, 19.0402, 105, 13, 5, 'night relax history'],
  ['빈', '오스트리아', 'europe', 48.2082, 16.3738, 110, 18, 5, 'art history cafe'],
  ['인터라켄', '스위스', 'europe', 46.6863, 7.8632, 120, 28, 5, 'nature activity'],
  ['두브로브니크', '크로아티아', 'europe', 42.6507, 18.0944, 125, 17, 6, 'nature history relax'],
  ['아테네', '그리스', 'europe', 37.9838, 23.7275, 115, 15, 5, 'history food'],
  ['이스탄불', '튀르키예', 'europe', 41.0082, 28.9784, 90, 13, 5, 'history food shopping'],
  ['에든버러', '영국', 'europe', 55.9533, -3.1883, 125, 19, 5, 'history nature'],
  ['레이캬비크', '아이슬란드', 'europe', 64.1466, -21.9426, 140, 30, 7, 'nature activity'],

  ['뉴욕', '미국', 'americas', 40.7128, -74.0060, 140, 30, 5, 'art shopping night food'],
  ['샌프란시스코', '미국', 'americas', 37.7749, -122.4194, 115, 27, 5, 'nature food art'],
  ['호놀룰루', '미국', 'americas', 21.3069, -157.8583, 90, 27, 5, 'relax nature activity shopping'],
  ['밴쿠버', '캐나다', 'americas', 49.2827, -123.1207, 115, 21, 5, 'nature activity food'],
  ['멕시코시티', '멕시코', 'americas', 19.4326, -99.1332, 140, 12, 6, 'food history art'],

  ['시드니', '호주', 'oceania', -33.8688, 151.2093, 90, 20, 5, 'nature food activity'],
  ['멜버른', '호주', 'oceania', -37.8136, 144.9631, 95, 19, 5, 'cafe art food'],
  ['케언스', '호주', 'oceania', -16.9186, 145.7781, 95, 20, 5, 'nature activity relax'],
  ['퀸스타운', '뉴질랜드', 'oceania', -45.0312, 168.6626, 140, 22, 6, 'nature activity'],
  ['괌', '미국령 괌', 'oceania', 13.4443, 144.7937, 45, 18, 3, 'relax shopping activity'],
];

export const destinations = rows.map(
  ([name, country, area, lat, lng, fare, perDay, minDays, tags]) => ({
    name, country, area, lat, lng, fare, perDay, minDays, tags: tags.split(' '),
  }),
);

/** 1인 기준 최소 예상 비용(만원). 숙박비는 하루 경비에 포함한다. */
export const minimumCost = (d, days) => d.fare + d.perDay * days;

export class NoMatchError extends Error {}

export function pickDestination(c, random = Math.random, pool = destinations) {
  const inArea = pool.filter((d) => {
    if (d.name === c.departure || (c.departure === '제주' && d.name === '제주시')) return false;
    if (c.scope === 'domestic') return d.area === 'domestic';
    if (d.area === 'domestic') return c.scope === 'any';
    return c.areas.length === 0 || c.areas.includes(d.area);
  });
  if (!inArea.length) throw new NoMatchError('조건에 맞는 여행지가 없어요. 지역을 넓혀 주세요.');
  const longEnough = inArea.filter((d) => d.minDays <= c.days);
  if (!longEnough.length) {
    const need = Math.min(...inArea.map((d) => d.minDays));
    throw new NoMatchError(`고른 지역은 최소 ${need}일이 필요해요. 일정을 늘리거나 지역을 넓혀 주세요.`);
  }
  let candidates = longEnough.filter((d) => minimumCost(d, c.days) <= c.budget);
  if (!candidates.length) {
    const need = Math.min(...longEnough.map((d) => minimumCost(d, c.days)));
    throw new NoMatchError(`이 조건이면 1인 예산이 최소 ${need}만원쯤 필요해요. 예산을 올리거나 일정을 줄여 주세요.`);
  }
  // 다시 뽑을 때는 방금 나온 곳을 피하되, 그곳뿐이라면 그대로 쓴다.
  const fresh = candidates.filter((d) => !c.exclude.includes(d.name));
  if (fresh.length) candidates = fresh;

  const weights = candidates.map(
    (d) => 1 + 3 * c.styles.filter((s) => d.tags.includes(s)).length,
  );
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r < 0) return candidates[i];
  }
  return candidates.at(-1);
}
