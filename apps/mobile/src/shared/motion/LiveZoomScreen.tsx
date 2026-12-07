import { avatarHeadColor } from "@openbot/brand/bloub-avatar";
import type { NativeStackNavigationProp } from "expo-router/native-stack";
import { type ParamListBase, StackActions, useIsFocused, useNavigation, useRoute } from "expo-router/react-navigation";
import { useThemeColor } from "heroui-native/hooks";
import {
  type ComponentType,
  type ReactNode,
  startTransition,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BackHandler, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  type AnimationCallback,
  type AnimationObject,
  defineAnimation,
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { BloubAvatar } from "@/features/agents/components/bloub-avatar";
import { useAvatarScale } from "@/features/settings/model/avatar-size";
import { supportLog } from "@/features/support/model/support-log";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { findChatAgent, sameAgentApartFromMessage } from "@/features/workspace/model/directory-agents";
import { openTraceMark } from "@/shared/lib/open-trace";
import { isAndroid } from "@/shared/lib/platform";
import {
  coverLiveZoomHome,
  type LiveZoom,
  LiveZoomSettledContext,
  liveZoomOf,
  releaseLiveZoomHome,
  resolveZoomAvatar,
  resolveZoomOrigin,
  type ZoomOrigin,
} from "./liveZoom";
import { chatBackHeld, holdPredictiveBack, predictiveBack, watchChatBackHolds } from "./predictiveBack";
import { useColorOSMotion } from "./useColorOSMotion";

/**
 * The open and close run one LINEAR clock (`visible`, 0 closed .. 1 open); the frame's style eases it.
 * Build 14 (Syed's phone, build 12 videos 97/98): a container transform. The chat is an OPAQUE rounded
 * card that grows out of the tapped element's rect to the full screen (and back into it), with the chat
 * inside fading in over the card's own surface, so home never shows through the chat. The card's clip is
 * two nested translated views (top edge, bottom edge) under one scale: transforms only, on the UI
 * thread, no layout per frame. The curve is critically damped (no overshoot, a gentle first frame).
 */
const OPEN_MS = 250;
const CLOSE_MS = 240;
const CLOSE_EASE = Easing.out(Easing.cubic);
const MORPH_AVATAR_BASE = 128;
/** Critical damping: 1 - (1 + kt)e^(-kt), normalised to reach 1 at t = 1 (k = 7.4: within 0.5 % at ~0.7). */
const CRIT_K = 5.4;
const CRIT_NORM = 1 - (1 + CRIT_K) * Math.exp(-CRIT_K);
function crit(t: number): number {
  "worklet";
  return (1 - (1 + CRIT_K * t) * Math.exp(-CRIT_K * t)) / CRIT_NORM;
}
/** Resume the open at the eased progress of a close that did not pop. */
function critInverse(value: number): number {
  "worklet";
  let low = 0;
  let high = 1;
  for (let step = 0; step < 24; step += 1) {
    const mid = (low + high) / 2;
    if (crit(mid) < value) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}
/** The chat fades in over the card's opaque surface from this share of the clock, over this share. */
const CONTENT_FADE_FROM = 0.35;
const CONTENT_FADE_SHARE = 0.45;
/**
 * The open clock advances at most this much per drawn frame: a slow frame (the chat's mount, a busy
 * render thread) never skips the open, so its first drawn frame is the start and every frame moves.
 */
const MAX_STEP_MS = 25;
/** The open settles by this at the latest (its deferred work then starts anyway). */
const SETTLE_BOUND_MS = 1200;
/** The card's corner on screen at the start, in dp (none once open: the chat fills the screen). */
const START_RADIUS = 24;
/**
 * The predictive gesture: how far it shrinks the chat more (at the full swipe, eased so a short swipe
 * already shows home around the card: build 12 video 97 kept it at ~0.99 for the whole drag), its corner,
 * and how far it shifts it toward the finger.
 */
const GESTURE_SCALE = 0.12;
const GESTURE_RADIUS = 32;
const GESTURE_SHIFT = 0;
/** Home dims at most this much under the open chat. */
const DIM = 0.2;
const SPRING_BACK = { stiffness: 1400, damping: 67, mass: 1 };
/**
 * Build 14 (video 97 frames 370-379: the drag stepped at 60 Hz at its start): each progress event (they
 * reach JS at most once a frame, fewer when it is busy) is followed on the UI thread over this long, so
 * the card moves on every 120 Hz frame.
 */
const FOLLOW_MS = 24;
/**
 * The longest any Back leaves a zoomed chat on top: its pop goes out when the close animation ends,
 * and in any case by then.
 */
export const BACK_HARD_MS = CLOSE_MS + 120;
/** A pop that left the chat on top this long after the hard bound: the chat shows again, Back works again. */
const RECOVER_MS = 300;
/**
 * The open clock: from where it is to 1 in OPEN_MS of drawn frames, each frame advancing by its real
 * time but at most MAX_STEP_MS (first frame: 0). Declared before every worklet that uses it.
 */
function openClock(callback: AnimationCallback): number {
  "worklet";
  const animation = defineAnimation<AnimationObject>(1, () => {
    "worklet";
    return {
      onFrame: (animation: { current: number; last: number }, now: number) => {
        const step = animation.last < 0 ? 0 : Math.min(MAX_STEP_MS, Math.max(0, now - animation.last));
        animation.last = now;
        animation.current = Math.min(1, animation.current + step / OPEN_MS);
        return animation.current >= 1;
      },
      onStart: (animation: { current: number; last: number }, value: number) => {
        animation.current = Math.max(0, Math.min(1, value));
        animation.last = -1;
      },
      callback,
      // The target, as withTiming's: Reanimated finishes at once an animation whose current equals the value.
      current: 1,
      toValue: 1,
      last: -1,
    };
  });
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: a Reanimated animation object stands in for the value it animates (as withTiming's does).
  return animation as unknown as number;
}
/** Diagnostic (council D18): a header Back soon after a cancelled gesture is logged. */
const CANCEL_LOG_MS = 1500;
let gestureCancelledAt = 0;

/** The Back of each zoomed chat in front, for the header Back (useLeaveChat). */
const chatBacks = new Map<string, () => boolean>();

/** Runs the chat's zoom Back. False when this chat closes the stack's way (not zoomed, ColorOS off). */
export function runChatBack(routeKey: string): boolean {
  return chatBacks.get(routeKey)?.() ?? false;
}

type MotionFlags = {
  /** A Back is taking this chat: whether its pop went out, and its hard bound. */
  leaving: { popped: boolean; timer: ReturnType<typeof setTimeout> } | null;
  recover: ReturnType<typeof setTimeout> | null;
  /** A predictive back gesture is undecided. */
  gestureOn: boolean;
  /** The open has finished once. */
  settled: boolean;
};

/**
 * The open, close and predictive back of a zoomed chat, on its live root. Never holds the route's
 * removal (no usePreventRemove): a Back starts the close and the chat pops itself when it ends, by
 * BACK_HARD_MS at the latest. A second Back joins the close. The pop is this route's own (`source`).
 * Every flag here is reset by focus, a cancel, the hard bound (+ recovery) or unmount.
 */
function useLiveZoomMotion(
  routeKey: string,
  zoom: LiveZoom,
  onSettled: () => void,
  visible: SharedValue<number>,
  gesture: SharedValue<number>,
  edge: SharedValue<number>,
  /** Build 14: 1 while the clock runs the close's curve (the open's mirrored), 0 for the open's. */
  closing: SharedValue<number>,
  /** Build 14: re-finds the element the chat closes into (it may have moved since the open). */
  resolveOrigin: () => void,
  /** Build 14: a close starts: the chat's frosts stop (home's blurs run again). */
  onClosing: () => void,
) {
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const focused = useIsFocused();
  const { enabled, reduceMotion } = useColorOSMotion();
  const active = isAndroid && enabled && !reduceMotion;
  const held = useSyncExternalStore(watchChatBackHolds, chatBackHeld);
  const mounted = useRef(true);
  const activeNow = useRef(active);
  activeNow.current = active;
  const settledCallback = useRef(onSettled);
  settledCallback.current = onSettled;
  const closingCallback = useRef(onClosing);
  closingCallback.current = onClosing;
  const st = useRef<MotionFlags>({ leaving: null, recover: null, gestureOn: false, settled: false }).current;

  const api = useRef({
    /** The open has finished: once, the chat's deferred work may start. */
    opened() {
      // Never during a close: the frosts and deferred content would commit under the moving chat.
      if (!mounted.current || st.settled || st.leaving) return;
      st.settled = true;
      // Build 14: the chat covers home now: home's blurs pause as the chat's frosts start.
      coverLiveZoomHome(routeKey);
      settledCallback.current();
    },
    /** The real pop of this chat; a no-op once the chat is not on top. */
    popNow() {
      const state = navigation.getState();
      if (state.routes[state.index]?.key !== routeKey) return;
      navigation.dispatch({ ...StackActions.pop(), source: routeKey, target: state.key });
    },
    /** The close animation ended: pop once. */
    closed() {
      const current = st.leaving;
      if (!current || current.popped) return;
      current.popped = true;
      api.popNow();
    },
    /** The chat is in front again after a Back (or a pop that did not take it): show it, clear every flag. */
    showAgain() {
      const current = st.leaving;
      st.leaving = null;
      if (current) clearTimeout(current.timer);
      if (st.recover) clearTimeout(st.recover);
      st.recover = null;
      st.gestureOn = false;
      const done = api.opened;
      scheduleOnUI(() => {
        "worklet";
        gesture.set(withSpring(0, SPRING_BACK));
        if (closing.get() > 0) {
          visible.set(critInverse(visible.get()));
          closing.set(0);
        }
        visible.set(
          openClock((finished) => {
            if (finished) scheduleOnRN(done);
          }),
        );
      });
    },
    dropGesture() {
      if (!st.gestureOn) return;
      st.gestureOn = false;
      gesture.set(withSpring(0, SPRING_BACK));
    },
    /** Every Back of a zoomed chat. False: not ours, the caller goes back the usual way. */
    back(): boolean {
      const sinceCancel = Date.now() - gestureCancelledAt;
      if (sinceCancel < CANCEL_LOG_MS)
        supportLog.add(
          "info",
          "app",
          `Chat Back ${sinceCancel} ms after a cancelled back gesture (leaving=${Boolean(st.leaving)}, focused=${navigation.isFocused()})`,
        );
      // ColorOS turned off, or home is no longer under the chat (a screen was pushed over it): the stack's way.
      if (!activeNow.current || zoom.nativeClose) return false;
      if (st.leaving) {
        return true;
      }
      if (!navigation.isFocused()) return false;
      const timer = setTimeout(() => {
        // A pop that still left the chat on top shows the chat again.
        st.recover = setTimeout(() => {
          st.recover = null;
          const state = navigation.getState();
          if (state.routes[state.index]?.key === routeKey) api.showAgain();
        }, RECOVER_MS);
        if (st.leaving?.popped) api.popNow();
        else api.closed();
      }, BACK_HARD_MS);
      st.leaving = { popped: false, timer };
      st.gestureOn = false;
      // Build 14: home's blurs run again under the closing card and the chat's frosts stop (their
      // scrim stands in), so the unmount at the end restarts nothing on home (build 12 video 97: a
      // 34 ms frame there). An open that comes back (showAgain) settles again.
      st.settled = false;
      releaseLiveZoomHome(routeKey);
      closingCallback.current();
      resolveOrigin();
      const done = api.closed;
      scheduleOnUI(() => {
        "worklet";
        const from = visible.get();
        const duration = Math.max(110, CLOSE_MS * from);
        // Reverse an unfinished open on its own path, including its avatar and content fades.
        if (from >= 1) closing.set(1);
        gesture.set(withTiming(0, { duration, easing: CLOSE_EASE }));
        visible.set(
          withTiming(0, { duration, easing: CLOSE_EASE }, (finished) => {
            if (finished) scheduleOnRN(done);
          }),
        );
      });
      return true;
    },
  }).current;

  // The open, from the mount's commit: the clock was 0 in the first commit (the chat's first drawn frame
  // is the start state) and its frame-clamped steps never skip a slow first frame (the first commit has
  // the rows, B8).
  useEffect(() => {
    const done = api.opened;
    visible.set(
      openClock((finished) => {
        "worklet";
        if (finished) scheduleOnRN(done);
      }),
    );
    // A slow device or an interrupted open still settles (the frost must come on).
    const bound = setTimeout(done, SETTLE_BOUND_MS);
    return () => clearTimeout(bound);
  }, [api, visible]);

  // Header Back reaches the close through runChatBack.
  useEffect(() => {
    const back = () => api.back();
    chatBacks.set(routeKey, back);
    return () => {
      if (chatBacks.get(routeKey) === back) chatBacks.delete(routeKey);
    };
  }, [api, routeKey]);

  // Focus (in front again) resets every flag a Back or a gesture can set; blur drops a gesture;
  // unmount clears the timers and lets home's blurs run again.
  useEffect(() => {
    mounted.current = true;
    const subscriptions = [
      navigation.addListener("focus", () => {
        if (st.leaving || st.gestureOn) api.showAgain();
      }),
      navigation.addListener("blur", () => {
        api.dropGesture();
      }),
    ];
    return () => {
      mounted.current = false;
      for (const unsubscribe of subscriptions) unsubscribe();
      const current = st.leaving;
      st.leaving = null;
      if (current) clearTimeout(current.timer);
      if (st.recover) clearTimeout(st.recover);
      st.recover = null;
      releaseLiveZoomHome(routeKey);
    };
  }, [api, navigation, routeKey, st]);

  // System Back without the predictive callback (3-button navigation, or while it is off): this
  // listener runs before React Navigation's. Off while a chat listener takes Back first (held).
  const listen = active && focused && !held;
  useEffect(() => {
    if (!listen) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => api.back());
    return () => subscription.remove();
  }, [api, listen]);

  // Predictive back (Android 14+, gesture navigation): the live chat follows the finger. Each event
  // only sets a shared value; the frame's style runs on the UI thread.
  const predictive = Boolean(predictiveBack) && listen;
  useEffect(() => {
    if (!predictive || !predictiveBack) return;
    const module = predictiveBack;
    const subscriptions = [
      module.addListener("onBackStart", ({ edge: swipeEdge, progress }) => {
        if (st.leaving || zoom.nativeClose || !navigation.isFocused()) return;
        st.gestureOn = true;
        // BackEventCompat.EDGE_LEFT = 0: the chat moves right, with the finger.
        edge.set(swipeEdge === 0 ? 1 : -1);
        gesture.set(progress);
      }),
      module.addListener("onBackProgress", ({ progress }) => {
        if (st.gestureOn) gesture.set(withTiming(progress, { duration: FOLLOW_MS, easing: Easing.linear }));
      }),
      module.addListener("onBackCancel", () => {
        gestureCancelledAt = Date.now();
        supportLog.add("info", "app", "Back gesture cancelled on a zoomed chat");
        api.dropGesture();
      }),
      module.addListener("onBackInvoke", () => {
        // Never swallowed: a Back the close cannot take goes back the stack's way.
        if (!api.back()) {
          api.dropGesture();
          if (navigation.isFocused() && navigation.canGoBack()) navigation.goBack();
        }
      }),
    ];
    const release = holdPredictiveBack();
    return () => {
      for (const subscription of subscriptions) subscription.remove();
      release();
      api.dropGesture();
    };
  }, [api, edge, gesture, navigation, predictive, st, zoom]);
}

function LiveZoomFrame({
  zoom,
  routeKey,
  agentId,
  serverId,
  children,
}: {
  zoom: LiveZoom;
  routeKey: string;
  agentId?: string;
  serverId?: string;
  children: ReactNode;
}) {
  const background = String(useThemeColor("background") ?? "#000");
  const agent = useMobileWorkspaceSelector(
    (current) => (agentId ? findChatAgent(current.agents, agentId, serverId, current.activeServer.id) : undefined),
    (previous, next) => previous !== undefined && next !== undefined && sameAgentApartFromMessage(previous, next),
  );
  const hasAgent = Boolean(agent);
  const avatarScale = useAvatarScale((state) => state.scale);
  const blobFill = agent ? avatarHeadColor(agent.avatarSeed, agent.avatarHue, agent.avatarColor) : background;
  const { width, height } = useWindowDimensions();
  const visible = useSharedValue(0);
  const gesture = useSharedValue(0);
  const edge = useSharedValue(1);
  const closing = useSharedValue(0);
  // A full-width list row would paint a screen-wide strip of the agent's color.
  const [openAvatar] = useState(() => (agentId ? zoom.avatarOrigin : undefined));
  const openOrigin = openAvatar ?? zoom.origin;
  const openFromAvatar = openAvatar !== undefined;
  const morphSize = openFromAvatar ? Math.min(openOrigin.width, openOrigin.height) : MORPH_AVATAR_BASE;
  const closeOrigin = useSharedValue(zoom.avatarOrigin ?? zoom.origin);
  useEffect(() => {
    if (zoom.avatarOrigin) return;
    resolveZoomAvatar(zoom.chatId, (rect) => {
      zoom.avatarOrigin = rect;
      closeOrigin.set(rect);
    });
  }, [zoom, closeOrigin]);
  const resolveOrigin = useCallback(() => {
    const update = (rect: ZoomOrigin) => {
      scheduleOnUI(() => {
        "worklet";
        // A late measurement would move the landing point under the shrinking card.
        if (visible.get() >= 0.35) closeOrigin.set(rect);
      });
    };
    if (!resolveZoomAvatar(zoom.chatId, update) && !zoom.avatarOrigin) resolveZoomOrigin(zoom, update);
  }, [zoom, visible, closeOrigin]);
  // One commit after the open (the chat's frosts start), one at a close's start (they stop).
  const [settled, setSettled] = useState(false);
  const onSettled = useCallback(() => setSettled(true), []);
  const onClosing = useCallback(() => setSettled(false), []);
  useLiveZoomMotion(routeKey, zoom, onSettled, visible, gesture, edge, closing, resolveOrigin, onClosing);
  const [chatShown, setChatShown] = useState(false);
  useEffect(() => {
    openTraceMark("zoom frame mounted");
  }, []);
  useEffect(() => {
    if (chatShown) return;
    const frame = requestAnimationFrame(() => {
      openTraceMark("chat mount requested");
      startTransition(() => setChatShown(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [chatShown]);
  // The card's geometry on this frame (all on the UI thread): its scale, the half height of its window
  // in the chat's own coordinates, and its centre on screen.
  const card = useDerivedValue(() => {
    const clock = visible.get();
    const isClosing = closing.get() > 0;
    const drag = 1 - (1 - gesture.get()) ** 3;
    const centreX = openOrigin.x + openOrigin.width / 2;
    if (isClosing) {
      const t = 1 - clock;
      const circleProgress = t;
      const rect = closeOrigin.get();
      const targetDiameter = Math.min(rect.width, rect.height) * (hasAgent ? avatarScale : 1);
      const targetScale = Math.max(0.05, targetDiameter / width);
      const travel = t;
      const scale = 1 - (1 - targetScale) * travel;
      const half = height / 2 - (height / 2 - width / 2) * circleProgress;
      const targetCentreX = rect.x + rect.width / 2;
      const targetCentreY = rect.y + rect.height / 2;
      const total = scale * (1 - GESTURE_SCALE * drag);
      const circleRadius = (width / 2) * circleProgress;
      return {
        clock,
        open: clock,
        contentOpacity: Math.max(0, 1 - t / 0.14),
        closing: true,
        t,
        scale: total,
        half: Math.min(height / 2, Math.max(width / 2, half)),
        x: (targetCentreX - width / 2) * travel,
        y: (targetCentreY - height / 2) * travel,
        radius: Math.max(circleRadius, (GESTURE_RADIUS * drag) / total),
      };
    }
    const open = crit(clock);
    const startScale = Math.min(1, Math.max(0.05, openOrigin.width / width));
    const scale = startScale + (1 - startScale) * open;
    const half = openOrigin.height / (2 * startScale) + (height / 2 - openOrigin.height / (2 * startScale)) * open;
    const centreY = openOrigin.y + openOrigin.height / 2;
    const total = scale * (1 - GESTURE_SCALE * drag);
    return {
      clock,
      open,
      contentOpacity: Math.min(1, Math.max(0, (clock - CONTENT_FADE_FROM) / CONTENT_FADE_SHARE)),
      closing: false,
      t: 0,
      scale: total,
      half: Math.min(height / 2, half),
      x: (centreX - width / 2) * (1 - open) + edge.get() * drag * width * GESTURE_SHIFT,
      y: (centreY - height / 2) * (1 - open),
      radius: (START_RADIUS * (1 - open) + GESTURE_RADIUS * drag) / total,
    };
  });
  const cardStyle = useAnimatedStyle(() => {
    const c = card.get();
    const opacity = c.closing && !hasAgent ? Math.min(1, Math.max(0, (1 - c.t) / 0.08)) : 1;
    return {
      opacity,
      transform: [{ translateX: c.x }, { translateY: c.y }, { scale: c.scale }],
    };
  });
  const topClipStyle = useAnimatedStyle(() => {
    const c = card.get();
    return { borderRadius: c.radius, transform: [{ translateY: height / 2 - c.half }] };
  });
  const bottomClipStyle = useAnimatedStyle(() => {
    const c = card.get();
    return { borderRadius: c.radius, transform: [{ translateY: 2 * c.half - height }] };
  });
  const cardSurfaceStyle = useAnimatedStyle(() => {
    const c = card.get();
    if (!c.closing || !hasAgent) return { opacity: 1 };
    return { opacity: Math.min(1, (1 - c.t) / 0.2) };
  });
  const contentStyle = useAnimatedStyle(() => {
    const c = card.get();
    return {
      opacity: c.contentOpacity,
      transform: [{ translateY: height / 2 - c.half }],
    };
  });
  const blobFillStyle = useAnimatedStyle(() => {
    const c = card.get();
    if (!hasAgent) return { opacity: 0 };
    if (!c.closing) return { opacity: openFromAvatar ? 1 - c.open : 0 };
    const fadeIn = Math.min(1, Math.max(0, (c.t - 0.14) / 0.24));
    const fadeOut = Math.min(1, Math.max(0, 1 - (c.t - 0.52) / 0.28));
    return {
      opacity: Math.min(fadeIn, fadeOut),
    };
  });
  const blobAvatarStyle = useAnimatedStyle(() => {
    const c = card.get();
    if (!hasAgent) return { opacity: 0 };
    const avatarBase = morphSize * (openFromAvatar ? avatarScale : Math.min(1, avatarScale));
    if (!c.closing) {
      const rect = openAvatar ?? closeOrigin.get();
      const diameter = Math.min(rect.width, rect.height) * avatarScale;
      const centreX = rect.x + rect.width / 2;
      const centreY = rect.y + rect.height / 2;
      return {
        opacity: 1 - c.contentOpacity,
        transform: [
          { translateX: ((centreX - openOrigin.x - openOrigin.width / 2) * (1 - c.open)) / c.scale },
          { translateY: ((centreY - openOrigin.y - openOrigin.height / 2) * (1 - c.open)) / c.scale },
          { scale: (diameter + (width - diameter) * c.open) / (avatarBase * c.scale) },
        ],
      };
    }
    return {
      opacity: Math.min(1, Math.max(0, (c.t - 0.18) / 0.34)),
      transform: [{ scale: width / avatarBase }],
    };
  });
  const dimStyle = useAnimatedStyle(() => {
    const c = card.get();
    return {
      backgroundColor: "#000",
      opacity: DIM * c.open,
    };
  });
  return (
    <View style={styles.fill}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, dimStyle]} />
      <Animated.View style={[StyleSheet.absoluteFill, cardStyle]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.clip, topClipStyle]}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.clip, bottomClipStyle]}>
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: background }, cardSurfaceStyle]}
            />
            <Animated.View renderToHardwareTextureAndroid={!settled} style={[StyleSheet.absoluteFill, contentStyle]}>
              <LiveZoomSettledContext.Provider value={settled}>
                {chatShown ? children : null}
              </LiveZoomSettledContext.Provider>
            </Animated.View>
            {agent ? (
              <Animated.View
                pointerEvents="none"
                style={[StyleSheet.absoluteFill, { backgroundColor: blobFill }, blobFillStyle]}
              />
            ) : null}
          </Animated.View>
        </Animated.View>
        {agent && !settled ? (
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.blobOverlay, blobAvatarStyle]}>
            <BloubAvatar
              agentId={agent.id}
              serverId={agent.serverId}
              hue={agent.avatarHue}
              color={agent.avatarColor}
              seed={agent.avatarSeed}
              avatarUrl={agent.avatarUrl}
              size={morphSize}
              maxScale={openFromAvatar ? undefined : 1}
              thinkingDots={false}
              animateIdle={false}
              activityMood="idle"
            />
          </Animated.View>
        ) : null}
      </Animated.View>
    </View>
  );
}

/**
 * The chat-like route's screen. A route the ColorOS zoom opened (decided by its options before it
 * mounts) draws inside the live zoom frame; any other route renders exactly as before.
 */
export function withLiveZoom<P extends object>(Screen: ComponentType<P>) {
  function LiveZoomScreen(props: P) {
    const route = useRoute();
    const routeKey = route.key;
    const [zoom] = useState(() => liveZoomOf(routeKey));
    if (!zoom) return <Screen {...props} />;
    const { params } = route;
    const agentId = params && "agentId" in params && typeof params.agentId === "string" ? params.agentId : undefined;
    const serverId = params && "serverId" in params && typeof params.serverId === "string" ? params.serverId : undefined;
    return (
      <LiveZoomFrame zoom={zoom} routeKey={routeKey} agentId={agentId} serverId={serverId}>
        <Screen {...props} />
      </LiveZoomFrame>
    );
  }
  return LiveZoomScreen;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clip: { overflow: "hidden" },
  blobOverlay: { alignItems: "center", justifyContent: "center" },
});
