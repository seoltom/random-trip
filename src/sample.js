// API 키가 없을 때 화면을 확인하기 위한 고정 샘플. 화면에 샘플임을 표시한다.
import { destinations } from './destinations.js';

export const sampleDestination = destinations.find((d) => d.name === '경주');
export const sampleConditions = { days: 2, budget: 30 };

const s = (time, name, category, lat, lng, description, stayMinutes, costKrw, moveMode, moveMinutes) => ({
  time, name, localName: name, category, lat, lng, description, stayMinutes, costKrw, moveMode, moveMinutes,
});

export const samplePlan = {
  title: '천년 도시에서 보내는 이틀',
  summary: '낮에는 고분 사이를 걷고 밤에는 연못에 비친 야경을 봅니다. 주요 유적이 가까이 모여 있어 천천히 다니기 좋습니다.',
  arrival: { description: '서울역에서 KTX로 경주역까지 2시간 남짓 걸립니다.', roundTripCostKrw: 100000 },
  stay: { area: '황리단길 주변', reason: '대릉원과 첨성대를 걸어서 갈 수 있습니다.', nightlyCostKrw: 50000 },
  localTransportCostKrw: 15000,
  days: [
    { theme: '고분과 야경', stops: [
      s('11:30', '황리단길', 'food', 35.8377, 129.2095, '한옥을 고친 식당과 카페가 모인 거리에서 점심을 먹습니다.', 90, 18000, 'none', 0),
      s('13:10', '대릉원', 'sight', 35.8383, 129.2107, '커다란 고분 사이 산책로를 걷고 천마총 내부를 둘러봅니다.', 80, 3000, 'walk', 5),
      s('14:40', '첨성대', 'sight', 35.8347, 129.2190, '신라의 천문 관측 시설로 알려진 석조 건축물입니다.', 40, 0, 'walk', 12),
      s('15:40', '국립경주박물관', 'sight', 35.8296, 129.2279, '금관과 성덕대왕신종을 볼 수 있습니다.', 100, 0, 'walk', 15),
      s('19:00', '동궁과 월지', 'sight', 35.8348, 129.2266, '해가 진 뒤 연못에 비친 누각을 봅니다.', 70, 3000, 'walk', 12),
    ] },
    { theme: '토함산의 아침', stops: [
      s('09:00', '석굴암', 'sight', 35.7950, 129.3493, '토함산 중턱에서 본존불을 만납니다.', 60, 0, 'none', 0),
      s('10:30', '불국사', 'sight', 35.7900, 129.3320, '다보탑과 석가탑이 있는 절을 둘러봅니다.', 90, 0, 'public', 20),
      s('13:30', '월정교', 'sight', 35.8292, 129.2181, '복원한 목조 다리를 건너며 여행을 마무리합니다.', 40, 0, 'public', 45),
    ] },
  ],
  tips: ['동궁과 월지는 저녁에 붐비니 해 지기 전에 도착하세요.', '운영 시간과 요금은 방문 전에 공식 안내에서 확인하세요.', '유적 사이는 자전거로도 다니기 좋습니다.'],
};
