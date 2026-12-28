import React, { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { useWeekStart } from '../data/CalendarsContext';
import { DateStr, addMonths, dayOfMonth, diffMonths, formatMonth, monthGrid, startOfMonth, today, weekdayLabels } from '../dates';
import { Theme, useTheme, useThemedStyles } from '../theme';

// A hand-built month grid: every calendar kind draws onto it. Dots are
// general events and training sessions; a tint fills the cell (logged cycle
// days); an outline marks a span (predicted period, fertile window).

/** A line of text in a day cell (detailed mode): an event's title, "🏃 8 km". */
export type Chip = { label: string; color: string; faded?: boolean };

export type DayMarks = {
  dots?: string[]; // colours, at most 4 shown
  chips?: Chip[]; // detailed mode: shown instead of dots, at most 3 then "+n"
  tint?: { color: string; strength: number }; // strength 0..1
  outline?: { color: string; dashed?: boolean };
  label?: string; // a tiny line under the number
};

type PageProps = {
  /** Taller cells listing each day's items (chips) instead of dots. */
  detailed?: boolean;
  selected?: DateStr | null;
  marks: Record<DateStr, DayMarks>;
  onSelect: (d: DateStr) => void;
};

export function MonthGrid({
  month,
  onMonthChange,
  swipeable,
  onSelect,
  ...page
}: PageProps & {
  month: DateStr;
  onMonthChange: (m: DateStr) => void;
  /** Swipe left or right across the grid to go to the next or previous month. */
  swipeable?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const weekStart = useWeekStart();
  const [width, setWidth] = useState(0);
  // The same function every time, so pages only redraw when what they show changes.
  const latestSelect = useRef(onSelect);
  latestSelect.current = onSelect;
  const select = useCallback((d: DateStr) => latestSelect.current(d), []);
  const pageProps = { ...page, onSelect: select, weekStart };
  return (
    <View>
      <View style={styles.header}>
        <Pressable hitSlop={12} onPress={() => onMonthChange(addMonths(month, -1))} style={styles.arrow}>
          <Text style={styles.arrowText}>‹</Text>
        </Pressable>
        <Pressable onPress={() => onMonthChange(today())}>
          <Text style={styles.month}>{formatMonth(month)}</Text>
        </Pressable>
        <Pressable hitSlop={12} onPress={() => onMonthChange(addMonths(month, 1))} style={styles.arrow}>
          <Text style={styles.arrowText}>›</Text>
        </Pressable>
      </View>
      <View style={styles.week}>
        {weekdayLabels(weekStart).map((l) => (
          <Text key={l} style={styles.weekday}>
            {l.slice(0, 2)}
          </Text>
        ))}
      </View>
      <View style={styles.clip} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 ? (
          // Keyed by width: turning the phone lays the strip out afresh.
          <Pager key={width} width={width} month={month} onMonthChange={onMonthChange} swipeable={swipeable} page={pageProps} />
        ) : (
          <MonthPage month={month} {...pageProps} />
        )}
      </View>
    </View>
  );
}

const SLIDE_MS = 240;

// The months sit side by side on a strip, each at a fixed place counted from
// the month first shown (page 0), and the strip slides. Pages never move on
// it, so there's no jump back to the middle (and no flicker) after a turn.
// Only the month shown and its neighbours are drawn.
function Pager({
  width,
  month,
  onMonthChange,
  swipeable,
  page,
}: {
  width: number;
  month: DateStr;
  onMonthChange: (m: DateStr) => void;
  swipeable?: boolean;
  page: PageProps & { weekStart: 0 | 1 };
}) {
  const [base] = useState(() => startOfMonth(month));
  const current = diffMonths(base, month);
  const x = useRef(new Animated.Value(0)).current;
  const target = useRef(0); // the page the strip rests on or is sliding to
  const latest = useRef(onMonthChange);
  latest.current = onMonthChange;

  const slideTo = useCallback(
    (n: number) => {
      target.current = n;
      Animated.timing(x, { toValue: -n * width, duration: SLIDE_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    },
    [x, width]
  );

  // Changed by the arrows or the title (a swipe is already sliding there). A
  // jump of several months slides in just the last one.
  useLayoutEffect(() => {
    const by = current - target.current;
    if (by === 0) return;
    if (Math.abs(by) > 1) x.setValue(-(current - Math.sign(by)) * width);
    slideTo(current);
  }, [current, slideTo, x, width]);

  // A mostly-sideways drag takes over from the day cells and the page's
  // vertical scroll, and the strip follows the finger. Letting go past a short
  // distance (or with a flick) turns the month; otherwise it slides back.
  const pan = useMemo(() => {
    // Where the strip was when the drag began: it may have been caught mid-slide.
    let from: number | null = null;
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        from = null;
        x.stopAnimation((v) => {
          from = v;
        });
      },
      onPanResponderMove: (_, g) => {
        if (from === null) return;
        const rest = -target.current * width;
        x.setValue(Math.max(rest - width, Math.min(rest + width, from + g.dx)));
      },
      onPanResponderRelease: (_, g) => {
        const turn = Math.abs(g.dx) >= 50 || Math.abs(g.vx) >= 0.3;
        const n = target.current + (turn ? (g.dx < 0 ? 1 : -1) : 0);
        slideTo(n);
        if (turn) latest.current(addMonths(base, n));
      },
      onPanResponderTerminate: () => slideTo(target.current),
    });
  }, [x, width, slideTo, base]);

  return (
    <Animated.View style={{ transform: [{ translateX: x }] }} {...(swipeable ? pan.panHandlers : null)}>
      {[current - 1, current, current + 1].map((n) => (
        // The month shown gives the strip its height; every month is six weeks tall.
        <View key={n} style={{ position: n === current ? 'relative' : 'absolute', top: 0, left: n * width, width }}>
          <MonthPage month={addMonths(base, n)} {...page} />
        </View>
      ))}
    </Animated.View>
  );
}

/** One month's six weeks of day cells. */
const MonthPage = memo(function MonthPage({
  month,
  weekStart,
  selected,
  marks,
  onSelect,
  detailed,
}: PageProps & { month: DateStr; weekStart: 0 | 1 }) {
  const styles = useThemedStyles(makeStyles);
  const theme = useTheme();
  const days = monthGrid(month, weekStart);
  const thisMonth = month.slice(0, 7);
  const now = today();
  return (
    <View>
      {[0, 1, 2, 3, 4, 5].map((w) => (
        <View key={w} style={styles.week}>
          {days.slice(w * 7, w * 7 + 7).map((d) => {
            const m = marks[d];
            const inMonth = d.slice(0, 7) === thisMonth;
            const isSel = d === selected;
            const isToday = d === now;
            return (
              <Pressable key={d} style={detailed ? styles.cellTall : styles.cell} onPress={() => onSelect(d)}>
                <View
                  style={[
                    styles.inner,
                    detailed && styles.innerTall,
                    m?.tint && { backgroundColor: withAlpha(m.tint.color, 0.15 + 0.55 * m.tint.strength) },
                    m?.outline && {
                      borderColor: m.outline.color,
                      borderWidth: 2,
                      borderStyle: m.outline.dashed ? 'dashed' : 'solid',
                    },
                    isSel && { borderColor: theme.primary, borderWidth: 2, borderStyle: 'solid' },
                  ]}
                >
                  <View style={[styles.numWrap, isToday && styles.todayBadge, detailed && isToday && styles.todayBadgeSmall]}>
                    <Text
                      style={[
                        styles.num,
                        detailed && styles.numTall,
                        !inMonth && { color: theme.textMuted, opacity: 0.5 },
                        isToday && styles.today,
                      ]}
                    >
                      {dayOfMonth(d)}
                    </Text>
                  </View>
                  {detailed ? (
                    <Chips chips={m?.chips ?? []} muted={!inMonth} />
                  ) : (
                    <View style={styles.dots}>
                      {(m?.dots ?? []).slice(0, 4).map((c, i) => (
                        <View key={i} style={[styles.dot, { backgroundColor: c }]} />
                      ))}
                    </View>
                  )}
                  {m?.label ? (
                    <Text style={styles.label} numberOfLines={1}>
                      {m.label}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const MAX_CHIPS = 3;

function Chips({ chips, muted }: { chips: Chip[]; muted: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const shown = chips.length > MAX_CHIPS ? chips.slice(0, MAX_CHIPS - 1) : chips;
  const more = chips.length - shown.length;
  return (
    <View style={[styles.chips, muted && { opacity: 0.45 }]}>
      {shown.map((c, i) => (
        <View key={i} style={[styles.chip, { backgroundColor: withAlpha(c.color, c.faded ? 0.12 : 0.22), borderLeftColor: c.color }]}>
          <Text style={[styles.chipText, c.faded && styles.chipFaded]} numberOfLines={1}>
            {c.label}
          </Text>
        </View>
      ))}
      {more > 0 ? <Text style={styles.more}>+{more} more</Text> : null}
    </View>
  );
}

/** '#rrggbb' with an alpha, as '#rrggbbaa'. */
export function withAlpha(hex: string, a: number): string {
  const v = Math.round(Math.max(0, Math.min(1, a)) * 255)
    .toString(16)
    .padStart(2, '0');
  return hex.length === 7 ? hex + v : hex;
}

const makeStyles = (theme: Theme) =>
  StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 8 },
    arrow: { paddingHorizontal: 16, paddingVertical: 4 },
    arrowText: { color: theme.primary, fontSize: 28, fontWeight: '300' },
    month: { color: theme.text, fontSize: 18, fontWeight: '700' },
    clip: { overflow: 'hidden' },
    week: { flexDirection: 'row', paddingHorizontal: 4 },
    weekday: { flex: 1, textAlign: 'center', color: theme.textMuted, fontSize: 12, fontWeight: '600', paddingVertical: 4 },
    cell: { flex: 1, aspectRatio: 0.9, padding: 2 },
    cellTall: { flex: 1, height: 96, padding: 1 },
    inner: { flex: 1, borderRadius: 10, alignItems: 'center', paddingTop: 4, borderWidth: 2, borderColor: 'transparent' },
    innerTall: { alignItems: 'stretch', paddingTop: 2, paddingHorizontal: 1, borderRadius: 6 },
    num: { color: theme.text, fontSize: 15, fontWeight: '500' },
    numTall: { textAlign: 'center', fontSize: 13 },
    // Today: the number in a filled circle of the accent colour.
    numWrap: { alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
    todayBadge: { backgroundColor: theme.primary, width: 26, height: 26, borderRadius: 13 },
    todayBadgeSmall: { width: 22, height: 22, borderRadius: 11 },
    today: { color: theme.primaryText, fontWeight: '800', opacity: 1 },
    dots: { flexDirection: 'row', gap: 3, marginTop: 4 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    label: { color: theme.textMuted, fontSize: 9, marginTop: 2 },
    chips: { gap: 2, marginTop: 2 },
    chip: { borderLeftWidth: 2, borderRadius: 3, paddingHorizontal: 2, paddingVertical: 1 },
    chipText: { color: theme.text, fontSize: 9.5, fontWeight: '600' },
    chipFaded: { color: theme.textMuted, textDecorationLine: 'line-through' },
    more: { color: theme.textMuted, fontSize: 9, fontWeight: '600', paddingLeft: 2 },
  });
