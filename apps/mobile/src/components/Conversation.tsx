// The pieces that make an ask box a conversation without a chat thread:
// a small "Earlier (N)" line that folds past answers away, a "New question"
// link, the "You asked" line on the answer card, and forgetting the
// conversation after a while away from the screen.

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { colors, fonts, radius, space } from '../lib/theme';
import { FORGET_AFTER_MS } from '../logic/conversation';
import { Icon } from './Icon';
import { T } from './ui';

export type EarlierTurn = {
  key: string | number;
  question: string;
  answer: string;
  /** Wines picked then, to look back at. */
  wines?: { id: string; label: string }[];
};

/** Calls `forget` when the screen comes back after FORGET_AFTER_MS away. */
export function useForgetWhenAway(forget: () => void) {
  const leftAt = useRef<number | null>(null);
  const latest = useRef(forget);
  latest.current = forget;
  useFocusEffect(
    useCallback(() => {
      if (leftAt.current !== null && Date.now() - leftAt.current > FORGET_AFTER_MS)
        latest.current();
      leftAt.current = null;
      return () => {
        leftAt.current = Date.now();
      };
    }, []),
  );
}

/** "Earlier (2)" on the left, "New question" on the right; the earlier answers open below. */
export function ConversationBar({ earlier, onNew }: { earlier: EarlierTurn[]; onNew: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.bar}>
        {earlier.length > 0 ? (
          <Pressable
            onPress={() => setOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            hitSlop={8}
            style={styles.barButton}
          >
            <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
              <Icon name="chevron" size={14} color={colors.textMuted} />
            </View>
            <T variant="caption" style={styles.earlierText}>
              {open ? `Hide earlier (${earlier.length})` : `Earlier (${earlier.length})`}
            </T>
          </Pressable>
        ) : (
          <View />
        )}
        <Pressable
          onPress={() => {
            setOpen(false);
            onNew();
          }}
          accessibilityRole="button"
          accessibilityLabel="New question: start over"
          hitSlop={8}
          style={styles.barButton}
        >
          <Icon name="plus" size={14} color={colors.accent} />
          <T variant="caption" style={styles.newText}>
            New question
          </T>
        </Pressable>
      </View>
      {open && earlier.map((t) => <PastTurn key={t.key} turn={t} />)}
    </View>
  );
}

function PastTurn({ turn }: { turn: EarlierTurn }) {
  const [showWines, setShowWines] = useState(false);
  const wines = turn.wines ?? [];
  return (
    <View style={styles.past}>
      <T variant="caption" style={styles.asked}>
        “{turn.question}”
      </T>
      {turn.answer ? (
        <T variant="body" style={{ fontSize: 14 }}>
          {turn.answer}
        </T>
      ) : null}
      {wines.length > 0 && (
        <Pressable onPress={() => setShowWines((s) => !s)} accessibilityRole="button" hitSlop={6}>
          <T variant="caption" style={styles.newText}>
            {showWines ? 'Hide these picks' : 'Show these picks'}
          </T>
        </Pressable>
      )}
      {showWines &&
        wines.map((w) => (
          <Pressable
            key={w.id}
            onPress={() => router.push({ pathname: '/wine/[id]', params: { id: w.id } })}
            accessibilityRole="button"
            hitSlop={4}
          >
            <T variant="body" style={{ fontSize: 14, color: colors.accent }}>
              {w.label}
            </T>
          </Pressable>
        ))}
    </View>
  );
}

/** The question an answer card is answering, in quotes. */
export function YouAsked({ question }: { question: string }) {
  return (
    <T variant="caption" style={styles.asked} numberOfLines={3}>
      You asked: “{question}”
    </T>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  barButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  earlierText: { fontSize: 14, color: colors.text },
  newText: { fontSize: 14, color: colors.accent, fontFamily: fonts.semibold },
  asked: { fontStyle: 'italic' },
  past: {
    gap: 4,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
