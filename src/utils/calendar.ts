import type { CalendarEvent, CalendarTrip, TimeFormat } from '../types';
import { MONTHS_SHORT, formatHourMinute, pad2 } from './time';

export var WEEKDAYS_MON_START = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export interface CalendarDayCell {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dateKey: string; // YYYY-MM-DD
  inCurrentMonth: boolean;
  isWeekend: boolean;
  isToday: boolean;
}

export function toDateKey(year: number, month: number, day: number): string {
  return String(year) + '-' + pad2(month) + '-' + pad2(day);
}

export function parseDateKey(key: string): { year: number; month: number; day: number } {
  var parts = key.split('-');
  return {
    year: parseInt(parts[0], 10) || 2026,
    month: parseInt(parts[1], 10) || 1,
    day: parseInt(parts[2], 10) || 1,
  };
}

export function getTodayParts(nowMs: number): {
  year: number;
  month: number;
  day: number;
  dateKey: string;
} {
  var d = new Date(nowMs);
  var y = d.getFullYear();
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return { year: y, month: m, day: day, dateKey: toDateKey(y, m, day) };
}

/** Builds a fixed 42-day (6 rows x 7 cols) Monday-to-Sunday grid for (year, month). */
export function buildMonthGridMonday(
  year: number,
  month: number,
  todayKey: string
): CalendarDayCell[] {
  var first = new Date(year, month - 1, 1);
  // JS getDay(): 0=Sun, 1=Mon..6=Sat -> Monday-first offset 0..6
  var offset = (first.getDay() + 6) % 7;
  var cells: CalendarDayCell[] = [];
  for (var i = 0; i < 42; i++) {
    var d = new Date(year, month - 1, 1 - offset + i);
    var cy = d.getFullYear();
    var cm = d.getMonth() + 1;
    var cd = d.getDate();
    var key = toDateKey(cy, cm, cd);
    var col = i % 7;
    cells.push({
      year: cy,
      month: cm,
      day: cd,
      dateKey: key,
      inCurrentMonth: cy === year && cm === month,
      isWeekend: col === 5 || col === 6,
      isToday: key === todayKey,
    });
  }
  return cells;
}

// ============================================================================
// 24절기 (1900 - 2100)
// ============================================================================

var SOLAR_TERMS = [
  '소한', '대한', '입춘', '우수', '경칩', '춘분',
  '청명', '곡우', '입하', '소만', '망종', '하지',
  '소서', '대서', '입추', '처서', '백로', '추분',
  '한로', '상강', '입동', '소설', '대설', '동지',
];

var SOLAR_TERM_INFO = [
  0, 21208, 42467, 63836, 85337, 107014,
  128867, 150921, 173149, 195551, 218072, 240693,
  263343, 285989, 308563, 331033, 353350, 375494,
  397447, 419210, 440795, 462224, 483532, 504758,
];

function getSolarTermDay(year: number, termIdx: number): number {
  // Base epoch: 1900-01-06 02:05:00 UTC (canonical base for SOLAR_TERM_INFO)
  var baseUtcMs = Date.UTC(1900, 0, 6, 2, 5, 0);
  var ms = 31556925974.7 * (year - 1900) + SOLAR_TERM_INFO[termIdx] * 60000 + baseUtcMs;
  return new Date(ms).getUTCDate();
}

function getSolarTerm(year: number, month: number, day: number): string {
  if (year < 1900 || year > 2100) return '';
  var idx1 = (month - 1) * 2;
  var idx2 = idx1 + 1;
  if (getSolarTermDay(year, idx1) === day) {
    return SOLAR_TERMS[idx1];
  }
  if (getSolarTermDay(year, idx2) === day) {
    return SOLAR_TERMS[idx2];
  }
  return '';
}

// ============================================================================
// Exact Lunar Calendar in Korean (1900 - 2100, KST 설날 합삭 보정 반영)
// ============================================================================

var LUNAR_INFO = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x055c0, 0x0ab60, 0x096d5, 0x092e0,
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4f0, 0x05270, 0x06a65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
  0x0d520,
];

var LUNAR_MONTHS = [
  '1월',
  '2월',
  '3월',
  '4월',
  '5월',
  '6월',
  '7월',
  '8월',
  '9월',
  '10월',
  '11월',
  '12월',
];

var LUNAR_DAYS = [
  '1일', '2일', '3일', '4일', '5일', '6일', '7일', '8일', '9일', '10일',
  '11일', '12일', '13일', '14일', '15일', '16일', '17일', '18일', '19일', '20일',
  '21일', '22일', '23일', '24일', '25일', '26일', '27일', '28일', '29일', '30일',
];

function lunarLeapMonth(y: number): number {
  return LUNAR_INFO[y - 1900] & 0xf;
}

function lunarLeapDays(y: number): number {
  if (lunarLeapMonth(y)) {
    return (LUNAR_INFO[y - 1900] & 0x10000) !== 0 ? 30 : 29;
  }
  return 0;
}

function lunarMonthDays(y: number, m: number): number {
  return (LUNAR_INFO[y - 1900] & (0x10000 >> m)) !== 0 ? 30 : 29;
}

function lunarYearDays(y: number): number {
  var sum = 348;
  var info = LUNAR_INFO[y - 1900];
  for (var i = 0x8000; i > 0x8; i >>= 1) {
    if ((info & i) !== 0) sum += 1;
  }
  return sum + lunarLeapDays(y);
}

export interface LunarDateInfo {
  label: string;
  fullLabel: string;
  isFestival: boolean;
  isSolarTerm: boolean;
  lunarYear: number;
  lunarMonth: number; // 1-12
  lunarDay: number; // 1-30
  isLeapMonth: boolean;
  isLastDayOfYear: boolean; // 섣달그믐 (last day of lunar month 12)
}

var lunarDateCache: { [key: number]: LunarDateInfo | null } = {};

export function getChineseLunarDate(
  year: number,
  month: number,
  day: number
): LunarDateInfo | null {
  var cacheKey = year * 10000 + month * 100 + day;
  if (cacheKey in lunarDateCache) {
    return lunarDateCache[cacheKey];
  }
  var result = computeChineseLunarDate(year, month, day);
  lunarDateCache[cacheKey] = result;
  return result;
}

function computeChineseLunarDate(
  year: number,
  month: number,
  day: number
): LunarDateInfo | null {
  if (year < 1900 || year > 2100) {
    return null;
  }

  var baseMs = Date.UTC(1900, 0, 31);
  var targetMs = Date.UTC(year, month - 1, day);
  var offset = Math.floor((targetMs - baseMs) / 86400000);
  if (offset < 0) return null;

  var lYear = 1900;
  var daysInYear = 0;
  for (; lYear <= 2100 && offset > 0; lYear++) {
    daysInYear = lunarYearDays(lYear);
    if (offset < daysInYear) {
      break;
    }
    offset -= daysInYear;
  }

  var leap = lunarLeapMonth(lYear);
  var isLeap = false;
  var leapDone = false;
  var lMonth = 1;
  var daysInMonth = 0;
  for (; lMonth <= 12 && offset >= 0; lMonth++) {
    if (leap > 0 && lMonth === leap + 1 && !isLeap && !leapDone) {
      lMonth--;
      isLeap = true;
      daysInMonth = lunarLeapDays(lYear);
    } else {
      daysInMonth = lunarMonthDays(lYear, lMonth);
    }
    if (offset < daysInMonth) {
      break;
    }
    offset -= daysInMonth;
    if (isLeap && lMonth === leap) {
      isLeap = false;
      leapDone = true;
    }
  }

  var lDay = offset + 1;
  var monthStr = (isLeap ? '윤' : '') + LUNAR_MONTHS[lMonth - 1];
  var dayStr = LUNAR_DAYS[lDay - 1] || '';
  var solarTerm = getSolarTerm(year, month, day);

  var festival = '';
  var festivalFull = '';
  if (!isLeap) {
    if (lMonth === 1 && lDay === 1) {
      festival = '설날';
    } else if (lMonth === 1 && lDay === 15) {
      festival = '대보름';
      festivalFull = '정월대보름';
    } else if (lMonth === 3 && lDay === 3) {
      festival = '삼짇날';
    } else if (lMonth === 4 && lDay === 8) {
      festival = '초파일';
      festivalFull = '부처님오신날';
    } else if (lMonth === 5 && lDay === 5) {
      festival = '단오';
    } else if (lMonth === 7 && lDay === 7) {
      festival = '칠석';
    } else if (lMonth === 7 && lDay === 15) {
      festival = '백중';
    } else if (lMonth === 8 && lDay === 15) {
      festival = '추석';
    } else if (lMonth === 9 && lDay === 9) {
      festival = '중양절';
    } else if (lMonth === 12 && lDay === lunarMonthDays(lYear, 12)) {
      festival = '섣달그믐';
    }
  }

  var label = festival
    ? festival
    : solarTerm
      ? solarTerm
      : lDay === 1
        ? '음 ' + monthStr
        : dayStr;

  var fullParts = ['음력 ' + monthStr + ' ' + dayStr];
  if (festival) {
    fullParts.push(festivalFull || festival);
  }
  if (solarTerm) {
    fullParts.push(solarTerm);
  }

  return {
    label: label,
    fullLabel: fullParts.join(' · '),
    isFestival: Boolean(festival),
    isSolarTerm: Boolean(solarTerm) && !festival,
    lunarYear: lYear,
    lunarMonth: lMonth,
    lunarDay: lDay,
    isLeapMonth: isLeap,
    isLastDayOfYear: !isLeap && lMonth === 12 && lDay === lunarMonthDays(lYear, 12),
  };
}

// ============================================================================
// 대한민국 국경일 · 법정 공휴일 · 대체공휴일 (CalendarDashboard 호환을 위해 export 명칭 유지)
// ============================================================================

export interface USHolidayInfo {
  title: string;
  isDayOff: boolean;
}

interface RawKoreanHoliday {
  dateKey: string;
  title: string;
  subLabel: string;
  subRule: 'weekend' | 'sunday' | 'none';
  isDayOff: boolean;
}

var koreanHolidaysCache: { [year: number]: { [dateKey: string]: USHolidayInfo } } = {};

export function getUSHolidaysForYear(year: number): { [dateKey: string]: USHolidayInfo } {
  if (year < 1900 || year > 2100) {
    return {};
  }
  if (koreanHolidaysCache[year]) {
    return koreanHolidaysCache[year];
  }
  var computed = computeKoreanHolidaysForYear(year);
  koreanHolidaysCache[year] = computed;
  return computed;
}

function computeKoreanHolidaysForYear(year: number): { [dateKey: string]: USHolidayInfo } {
  var rawList: RawKoreanHoliday[] = [];

  // 1. 양력 국경일 및 법정 공휴일
  rawList.push({
    dateKey: toDateKey(year, 1, 1),
    title: '신정',
    subLabel: '신정',
    subRule: 'none',
    isDayOff: true,
  });

  rawList.push({
    dateKey: toDateKey(year, 3, 1),
    title: '삼일절',
    subLabel: '삼일절',
    subRule: year >= 2022 ? 'weekend' : 'none',
    isDayOff: true,
  });

  if (year >= 2026) {
    rawList.push({
      dateKey: toDateKey(year, 5, 1),
      title: '노동절',
      subLabel: '노동절',
      subRule: 'weekend',
      isDayOff: true,
    });
  } else {
    rawList.push({
      dateKey: toDateKey(year, 5, 1),
      title: '근로자의 날',
      subLabel: '근로자의 날',
      subRule: 'none',
      isDayOff: false,
    });
  }

  rawList.push({
    dateKey: toDateKey(year, 5, 5),
    title: '어린이날',
    subLabel: '어린이날',
    subRule: year >= 2014 ? 'weekend' : 'none',
    isDayOff: true,
  });

  rawList.push({
    dateKey: toDateKey(year, 6, 6),
    title: '현충일',
    subLabel: '현충일',
    subRule: 'none',
    isDayOff: true,
  });

  var isJeheonDayOff = year <= 2007 || year >= 2026;
  rawList.push({
    dateKey: toDateKey(year, 7, 17),
    title: '제헌절',
    subLabel: '제헌절',
    subRule: year >= 2026 ? 'weekend' : 'none',
    isDayOff: isJeheonDayOff,
  });

  rawList.push({
    dateKey: toDateKey(year, 8, 15),
    title: '광복절',
    subLabel: '광복절',
    subRule: year >= 2021 ? 'weekend' : 'none',
    isDayOff: true,
  });

  rawList.push({
    dateKey: toDateKey(year, 10, 3),
    title: '개천절',
    subLabel: '개천절',
    subRule: year >= 2021 ? 'weekend' : 'none',
    isDayOff: true,
  });

  var isHangeulDayOff = year <= 1990 || year >= 2013;
  rawList.push({
    dateKey: toDateKey(year, 10, 9),
    title: '한글날',
    subLabel: '한글날',
    subRule: year >= 2021 ? 'weekend' : 'none',
    isDayOff: isHangeulDayOff,
  });

  rawList.push({
    dateKey: toDateKey(year, 12, 25),
    title: '성탄절',
    subLabel: '성탄절',
    subRule: year >= 2023 ? 'weekend' : 'none',
    isDayOff: true,
  });

  // 임기만료 전국 선거일
  if (year === 2026) {
    rawList.push({
      dateKey: '2026-06-03',
      title: '지방선거',
      subLabel: '지방선거',
      subRule: 'none',
      isDayOff: true,
    });
  } else if (year === 2028) {
    rawList.push({
      dateKey: '2028-04-12',
      title: '국회의원선거',
      subLabel: '국회의원선거',
      subRule: 'none',
      isDayOff: true,
    });
  }

  // 2. 음력 법정 공휴일 (설날 연휴 3일, 부처님오신날, 추석 연휴 3일)
  var cursor = new Date(year, 0, 1);
  while (cursor.getFullYear() === year) {
    var cm = cursor.getMonth() + 1;
    var cd = cursor.getDate();
    var lunar = getChineseLunarDate(year, cm, cd);
    if (lunar && !lunar.isLeapMonth) {
      var dk = toDateKey(year, cm, cd);
      if (lunar.isLastDayOfYear) {
        rawList.push({
          dateKey: dk,
          title: '설날 연휴',
          subLabel: '설날',
          subRule: year >= 2014 ? 'sunday' : 'none',
          isDayOff: true,
        });
      } else if (lunar.lunarMonth === 1 && lunar.lunarDay === 1) {
        rawList.push({
          dateKey: dk,
          title: '설날',
          subLabel: '설날',
          subRule: year >= 2014 ? 'sunday' : 'none',
          isDayOff: true,
        });
      } else if (lunar.lunarMonth === 1 && lunar.lunarDay === 2) {
        rawList.push({
          dateKey: dk,
          title: '설날 연휴',
          subLabel: '설날',
          subRule: year >= 2014 ? 'sunday' : 'none',
          isDayOff: true,
        });
      } else if (lunar.lunarMonth === 4 && lunar.lunarDay === 8) {
        rawList.push({
          dateKey: dk,
          title: '부처님오신날',
          subLabel: '부처님오신날',
          subRule: year >= 2023 ? 'weekend' : 'none',
          isDayOff: true,
        });
      } else if (lunar.lunarMonth === 8 && lunar.lunarDay === 14) {
        rawList.push({
          dateKey: dk,
          title: '추석 연휴',
          subLabel: '추석',
          subRule: year >= 2014 ? 'sunday' : 'none',
          isDayOff: true,
        });
      } else if (lunar.lunarMonth === 8 && lunar.lunarDay === 15) {
        rawList.push({
          dateKey: dk,
          title: '추석',
          subLabel: '추석',
          subRule: year >= 2014 ? 'sunday' : 'none',
          isDayOff: true,
        });
      } else if (lunar.lunarMonth === 8 && lunar.lunarDay === 16) {
        rawList.push({
          dateKey: dk,
          title: '추석 연휴',
          subLabel: '추석',
          subRule: year >= 2014 ? 'sunday' : 'none',
          isDayOff: true,
        });
      }
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  // 3. 날짜별 병합 및 대체공휴일 계산
  var byDate: { [key: string]: RawKoreanHoliday[] } = {};
  for (var i = 0; i < rawList.length; i++) {
    var entry = rawList[i];
    if (!byDate[entry.dateKey]) {
      byDate[entry.dateKey] = [];
    }
    byDate[entry.dateKey].push(entry);
  }

  var map: { [dateKey: string]: USHolidayInfo } = {};
  var subTriggers: { fromKey: string; subLabel: string }[] = [];
  var sortedKeys = Object.keys(byDate).sort();

  for (var k = 0; k < sortedKeys.length; k++) {
    var dateKey = sortedKeys[k];
    var items = byDate[dateKey];
    var titles: string[] = [];
    var dayOffItems: RawKoreanHoliday[] = [];

    for (var m = 0; m < items.length; m++) {
      if (titles.indexOf(items[m].title) < 0) {
        titles.push(items[m].title);
      }
      if (items[m].isDayOff) {
        dayOffItems.push(items[m]);
      }
    }

    map[dateKey] = {
      title: titles.join(' · '),
      isDayOff: dayOffItems.length > 0,
    };

    if (dayOffItems.length === 0) {
      continue;
    }

    var p = parseDateKey(dateKey);
    var wd = new Date(p.year, p.month - 1, p.day).getDay();

    if (wd === 0) {
      // 일요일과 겹침: 토·일 대상 및 일요일 대상(설·추석) 모두 대체공휴일 발생
      for (var s0 = 0; s0 < dayOffItems.length; s0++) {
        if (
          dayOffItems[s0].subRule === 'weekend' ||
          dayOffItems[s0].subRule === 'sunday'
        ) {
          subTriggers.push({ fromKey: dateKey, subLabel: dayOffItems[s0].subLabel });
        }
      }
    } else if (wd === 6) {
      // 토요일과 겹침: 국경일·부처님오신날·노동절·어린이날·성탄절 대체공휴일 발생
      for (var s6 = 0; s6 < dayOffItems.length; s6++) {
        if (dayOffItems[s6].subRule === 'weekend') {
          subTriggers.push({ fromKey: dateKey, subLabel: dayOffItems[s6].subLabel });
        }
      }
    } else if (dayOffItems.length > 1) {
      // 평일에 다른 공휴일과 겹침: 겹친 추가 공휴일 수만큼 대체공휴일 발생
      var eligible: RawKoreanHoliday[] = [];
      for (var sw = 0; sw < dayOffItems.length; sw++) {
        if (dayOffItems[sw].subRule !== 'none') {
          eligible.push(dayOffItems[sw]);
        }
      }
      var needed = Math.min(dayOffItems.length - 1, eligible.length);
      for (var en = eligible.length - needed; en < eligible.length; en++) {
        subTriggers.push({ fromKey: dateKey, subLabel: eligible[en].subLabel });
      }
    }
  }

  for (var st = 0; st < subTriggers.length; st++) {
    var trig = subTriggers[st];
    var tp = parseDateKey(trig.fromKey);
    var cand = new Date(tp.year, tp.month - 1, tp.day + 1);
    while (cand.getFullYear() === year) {
      var cwd = cand.getDay();
      var cdk = toDateKey(cand.getFullYear(), cand.getMonth() + 1, cand.getDate());
      var existing = map[cdk];
      if (cwd !== 0 && cwd !== 6 && (!existing || !existing.isDayOff)) {
        map[cdk] = {
          title: '대체공휴일(' + trig.subLabel + ')',
          isDayOff: true,
        };
        break;
      }
      cand.setDate(cand.getDate() + 1);
    }
  }

  return map;
}

// ============================================================================
// Formatting Helpers
// ============================================================================

function formatHHMM(hhmm: string | undefined, timeFormat: TimeFormat): string {
  if (!hhmm) return '';
  var parts = hhmm.split(':');
  var h = parseInt(parts[0], 10);
  var m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return hhmm;
  return formatHourMinute(h, m, timeFormat);
}

export function formatEventTimeRange(ev: CalendarEvent, timeFormat: TimeFormat): string {
  if (ev.allDay) return 'All Day';
  var start = formatHHMM(ev.startTime, timeFormat);
  var end = formatHHMM(ev.endTime, timeFormat);
  if (!end || end === start) return start;
  return start + ' – ' + end;
}

export function diffDateKeys(fromKey: string, toKey: string): number {
  var a = parseDateKey(fromKey);
  var b = parseDateKey(toKey);
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) /
      86400000
  );
}

export interface TripCountdownInfo {
  badge: string;
  dateLabel: string;
  isOngoing: boolean;
  isSoon: boolean;
}

export function formatTripCountdown(
  trip: CalendarTrip,
  todayKey: string
): TripCountdownInfo {
  var daysUntil = diffDateKeys(todayKey, trip.startDate);
  var p = parseDateKey(trip.startDate);
  var dateLabel = MONTHS_SHORT[p.month - 1] + ' ' + String(p.day);

  if (daysUntil < 0) {
    var dayNum = -daysUntil + 1;
    var badge =
      trip.days > 1
        ? 'Day ' + String(dayNum) + '/' + String(trip.days)
        : 'Today';
    return {
      badge: badge,
      dateLabel: '',
      isOngoing: true,
      isSoon: true,
    };
  }
  if (daysUntil === 0) {
    return {
      badge: 'Today',
      dateLabel: '',
      isOngoing: true,
      isSoon: true,
    };
  }
  if (daysUntil === 1) {
    return {
      badge: 'Tomorrow',
      dateLabel: '',
      isOngoing: false,
      isSoon: true,
    };
  }
  return {
    badge: 'In ' + String(daysUntil) + 'd',
    dateLabel: dateLabel,
    isOngoing: false,
    isSoon: daysUntil <= 7,
  };
}

export function getNextUpcomingHoliday(
  todayKey: string,
  maxDays?: number
): { dateKey: string; title: string } | null {
  var parts = parseDateKey(todayKey);
  var years = [parts.year, parts.year + 1];
  var bestDate = '';
  var bestTitle = '';

  for (var y = 0; y < years.length; y++) {
    var hMap = getUSHolidaysForYear(years[y]);
    var keys = Object.keys(hMap);
    for (var k = 0; k < keys.length; k++) {
      var dk = keys[k];
      var info = hMap[dk];
      if (!info || !info.isDayOff) continue;
      if (dk < todayKey) continue;
      if (!bestDate || dk < bestDate) {
        bestDate = dk;
        bestTitle = info.title;
      }
    }
  }

  if (!bestDate) return null;
  if (typeof maxDays === 'number' && diffDateKeys(todayKey, bestDate) > maxDays) {
    return null;
  }
  return { dateKey: bestDate, title: bestTitle };
}

export function formatRelativeDayLabel(selectedKey: string, todayKey: string): string {
  if (selectedKey === todayKey) return 'Today';
  var diffDays = diffDateKeys(todayKey, selectedKey);
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays === -1) return 'Yesterday';
  if (diffDays > 1 && diffDays <= 30) return 'In ' + String(diffDays) + 'd';
  if (diffDays < -1 && diffDays >= -30) return String(-diffDays) + 'd ago';
  return '';
}
