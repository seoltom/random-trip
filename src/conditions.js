import { z } from 'zod';

export const STYLES = {
  nature: '자연', food: '맛집', history: '역사·문화', relax: '휴양', activity: '액티비티',
  shopping: '쇼핑', night: '야경', cafe: '카페', art: '예술·전시',
};
export const AREAS = {
  japan: '일본', eastasia: '동아시아', southeast: '동남아', europe: '유럽', americas: '미주', oceania: '대양주',
};
export const TRANSPORTS = { public: '대중교통', car: '렌터카', walk: '도보 위주', any: '상관없음' };
export const COMPANIONS = { solo: '혼자', couple: '연인', friends: '친구', kids: '아이와 가족', parents: '부모님과' };
export const PACES = { slow: '느긋하게', normal: '적당히', busy: '알차게' };
export const STAYS = { any: '상관없음', budget: '게스트하우스', hotel: '호텔', local: '한옥·현지 숙소', resort: '리조트' };
export const DEPARTURES = ['서울', '인천', '수원', '대전', '대구', '광주', '부산', '제주'];

const keys = (o) => z.enum(Object.keys(o));
const isRealDate = (s) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
};

export const conditionsSchema = z.object({
  scope: z.enum(['domestic', 'overseas', 'any']),
  areas: z.array(keys(AREAS)).max(6).default([]),
  departure: z.enum(DEPARTURES),
  days: z.number().int().min(1).max(10),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate).nullable().default(null),
  budget: z.number().int().min(5).max(2000), // 1인 총액, 만원
  people: z.number().int().min(1).max(10),
  companion: keys(COMPANIONS),
  transport: keys(TRANSPORTS),
  styles: z.array(keys(STYLES)).max(9).default([]),
  pace: keys(PACES),
  stay: keys(STAYS),
  note: z.string().trim().max(200).default(''),
  exclude: z.array(z.string().max(30)).max(20).default([]),
});
