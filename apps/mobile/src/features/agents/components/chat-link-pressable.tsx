import { useNavigation, useRoute } from "expo-router/react-navigation";
import { type ComponentProps, createContext, useContext, useEffect, useRef } from "react";
import { Pressable, useWindowDimensions, type ViewInstance } from "react-native";
import { openChatFromPane, useChatListPane } from "@/features/agents/components/chat-list-pane-context";
import type { createChatNavigationGate } from "@/features/agents/model/chat-navigation-gate";
import { useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { haptics } from "@/shared/lib/haptics";
import { openTraceMark, openTraceStart } from "@/shared/lib/open-trace";
import { isAndroid } from "@/shared/lib/platform";
import { armLiveZoom, registerZoomSource, type ZoomOrigin } from "@/shared/motion/liveZoom";
import { useColorOSMotion } from "@/shared/motion/useColorOSMotion";

export const ChatNavigationGateContext = createContext<ReturnType<typeof createChatNavigationGate> | null>(null);

let lastZoomTap: { chatId?: string; at: number } = { at: 0 };
const ZOOM_TAP_GUARD_MS = 250;

export function ChatLinkPressable({
  chatId,
  prefetchServerId,
  onOpen,
  onPress,
  onPressIn,
  ...props
}: ComponentProps<typeof Pressable> & {
  chatId?: string;
  /**
   * Build 11: the agent's server. With it, a touch on the row starts reading the agent chat's latest
   * page (the read the chat makes on mount, deduplicated by the store), so the chat is often ready on
   * its first commit.
   */
  prefetchServerId?: string;
  onOpen?: () => void;
}) {
  const conversationStore = useMobileWorkspaceSelector((current) => current.conversationStore);
  const loadConversation = useMobileWorkspaceSelector((current) => current.loadConversation);
  const gate = useContext(ChatNavigationGateContext);
  const pane = useChatListPane();
  const route = useRoute();
  const navigation = useNavigation();
  const mounted = useRef(true);
  const { enabled: colorOS, reduceMotion } = useColorOSMotion();
  // ColorOS motion on Android: the chat zooms open from the row (iOS keeps Link.AppleZoom).
  const zoom = isAndroid && colorOS && !reduceMotion && !pane;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Build 14: the chat grows out of this element and shrinks back into it (re-found by the chat's id).
  const element = useRef<ViewInstance>(null);
  const lastRect = useRef<ZoomOrigin | null>(null);
  const window = useWindowDimensions();
  const measure = useRef((done: (rect: ZoomOrigin) => void) => {
    element.current?.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) lastRect.current = { x, y, width, height };
      done({ x, y, width, height });
    });
  }).current;
  useEffect(() => {
    if (!zoom || !chatId) return;
    return registerZoomSource(chatId, measure);
  }, [zoom, chatId, measure]);

  return (
    <Pressable
      {...props}
      ref={element}
      onLayout={() => {
        if (zoom) measure(() => undefined);
      }}
      onPressIn={(event) => {
        if (zoom) measure(() => undefined);
        if (chatId && prefetchServerId && !conversationStore.isUpToDate(chatId))
          void loadConversation(chatId, prefetchServerId).catch(() => undefined);
        onPressIn?.(event);
      }}
      onPress={(event) => {
        if (event.defaultPrevented) return;
        openTraceStart("row tap");
        void haptics.impact("soft");
        onOpen?.();
        event.persist();
        // Build 11.3 council A6: a zoom-open navigates even if this row remounted meanwhile (a list
        // refresh or a settings re-render between the tap and the push dropped the open silently).
        // Link's handler pushes through the router, not through this instance.
        const navigate = () => {
          openTraceMark("navigate called (after the gate)");
          if (mounted.current || zoom) onPress?.(event);
        };
        const go = () => {
          openTraceMark("go: gate request");
          if (pane) openChatFromPane(pane, chatId, navigate);
          else if (gate && colorOS && route.name === "connected") gate.request(navigate, navigation.isFocused);
          else navigate();
        };
        if (!zoom) {
          go();
          return;
        }
        const now = Date.now();
        if (lastZoomTap.chatId === chatId && now - lastZoomTap.at < ZOOM_TAP_GUARD_MS) return;
        lastZoomTap = { chatId, at: now };
        const { pageY, locationY } = event.nativeEvent;
        const origin: ZoomOrigin = lastRect.current
          ? { ...lastRect.current }
          : { x: 0, y: pageY - locationY, width: window.width, height: 72 };
        armLiveZoom(origin, chatId, measure);
        measure((rect) => {
          if (rect.width > 0 && rect.height > 0) Object.assign(origin, rect);
        });
        go();
      }}
    />
  );
}
