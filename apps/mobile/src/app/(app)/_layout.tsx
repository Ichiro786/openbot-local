import type { AgentTasksSnapshot } from "@openbot/contracts/ipc";
import { useQueryClient } from "@tanstack/react-query";
import { router, useGlobalSearchParams, useSegments } from "expo-router";
import type { NativeStackNavigationOptions } from "expo-router/native-stack";
import { type NavigationState, useNavigationState } from "expo-router/react-navigation";
import { Stack } from "expo-router/stack";
import { useThemeColor } from "heroui-native/hooks";
import { type PropsWithChildren, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Keyboard, TextInput } from "react-native";
import { useCSSVariable } from "uniwind";
import { ChatNavigationGateContext } from "@/features/agents/components/chat-link-pressable";
import { ChatListPaneProvider } from "@/features/agents/components/chat-list-pane-context";
import { agentPageFullScreen, forgetAgentPage } from "@/features/agents/model/agent-page-presentation";
import { createChatNavigationGate } from "@/features/agents/model/chat-navigation-gate";
import { ConnectedScreen } from "@/features/agents/screens/connected-screen";
import { whenUnlocked } from "@/features/app-lock/model/app-lock";
import { useMobileSession, useQueryScope } from "@/features/auth/context/mobile-session-context";
import { AudioWaveformHost } from "@/features/chat/components/audio-waveform-host";
import { MermaidRendererHost } from "@/features/chat/components/mermaid-renderer-host";
import { OutboxProvider } from "@/features/chat/context/outbox-context";
import { QueuedMessagesProvider } from "@/features/chat/context/queued-messages-context";
import { requestComposerText } from "@/features/chat/model/composer-requests";
import { setLiveActivityNavigator } from "@/features/live-activity/model/live-activity-link";
import { HomeOnboardingProvider, useHomeOnboarding } from "@/features/onboarding/context/home-onboarding-context";
import type { NotificationTarget, WorkflowTarget } from "@/features/push-notifications/push-notifications-native.types";
import { useNotificationTaps } from "@/features/push-notifications/use-notification-taps";
import type { QuickActionTarget } from "@/features/quick-actions/model/quick-action-items";
import { shareOpenBot } from "@/features/quick-actions/model/share-app";
import { setQuickActionNavigator } from "@/features/quick-actions/quick-actions-native";
import { screenOpenProbe } from "@/features/screen-metrics/screen-open-probe";
import { requestHomeSearch } from "@/features/search/model/home-search-request";
import { AppDrawerShell, useAppDrawer } from "@/features/servers/components/app-drawer-shell";
import { watchAndroidShares } from "@/features/share/model/android-share-watch";
import { setShareSheetOpener } from "@/features/share/model/share-sheet-opener";
import type { ShortcutOpenTarget } from "@/features/shortcuts/model/shortcut-target";
import { ShortcutVoiceCallStarter, startShortcutVoiceCall } from "@/features/shortcuts/shortcut-voice-call";
import { logShortcutVoice, setShortcutNavigator } from "@/features/shortcuts/shortcuts-native";
import { VoiceCallHost } from "@/features/voice/components/voice-call-host";
import {
  MobileWorkspaceProvider,
  useMobileWorkspaceReader,
} from "@/features/workspace/context/mobile-workspace-context";
import { findChatAgent } from "@/features/workspace/model/directory-agents";
import {
  knownSideThread,
  type OutsideTarget,
  type OutsideTargetSources,
  outsideDestination,
  type SideThreadDestination,
  sideThreadDestination,
} from "@/features/workspace/model/outside-target";
import { queryKeys } from "@/features/workspace/model/query-keys";
import { AdaptiveSplit, useSplitLayout } from "@/shared/components/adaptive-split";
import { androidBackOptions } from "@/shared/components/android-header-button";
import { headerFontOptions } from "@/shared/lib/app-font";
import { useReducedMotion } from "@/shared/lib/motion";
import { isAndroid, isIOS } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { forgetLiveZoom, liveZoomFor } from "@/shared/motion/liveZoom";
import { colorOSMotionEnabled, useColorOSPageAnimation } from "@/shared/motion/useColorOSMotion";

const NOTIFICATION_CHANNEL_WAIT_MS = 8_000;
const THREAD_LOOKUP_MS = 8_000;

const refocusNameField = isAndroid
  ? {
      transitionEnd: (event: { data: { closing: boolean } }) => {
        if (event.data.closing) return;
        const input = TextInput.State.currentlyFocusedInput();
        if (!input) return;
        if (colorOSMotionEnabled() && Keyboard.isVisible()) return;
        input.blur();
        input.focus();
      },
    }
  : undefined;

function liveZoomListeners({ route }: { route: { key?: string } }) {
  const key = route.key;
  return {
    transitionEnd: (event: { data?: { closing?: boolean } }) => {
      if (event.data?.closing && key !== undefined) forgetLiveZoom(key);
    },
  };
}

export const unstable_settings = {
  anchor: "connected",
};

const WORKSPACE_PAGES = new Set([
  "server-routines/index",
  "server-routines/agent-routine",
  "server-routines/channel-routine",
  "server-tasks",
  "server-workflows/index",
  "server-workflows/workflow",
  "server-workflows/runs",
  "server-workflows/run",
  "server-workflows/versions",
  "server-workflows/version",
  "server-workflows/github-events",
  "workflow-editor",
  "server-usage/index",
  "server-library",
  "server-marketplace/index",
  "remote-desktop/[serverId]",
  "browser/[agentId]",
]);

const CHAT_PAGES = new Set([
  "connected",
  "chat/[agentId]",
  "side-question/[agentId]",
  "task/[taskId]",
  "channel/[channelId]",
  "code-preview/[previewId]",
  "image-gallery/[galleryId]",
]);

function shownWorkspacePage(state: NavigationState): string | null {
  const pages = state.routes.find((route) => route.name === "(app)")?.state?.routes ?? [];
  const topPage = pages.findLast((route) => WORKSPACE_PAGES.has(route.name) || CHAT_PAGES.has(route.name));
  return topPage && WORKSPACE_PAGES.has(topPage.name) ? (topPage.key ?? topPage.name) : null;
}

type ShownScreen = { agentId: string; serverId: string | null; taskId: string | null } | null;

function shownScreen(screen: string | undefined, agentId: unknown, serverId: unknown, taskId: unknown): ShownScreen {
  if (typeof agentId !== "string") return null;
  const shownServerId = typeof serverId === "string" && serverId ? serverId : null;
  if (screen === "chat") return { agentId, serverId: shownServerId, taskId: null };
  if (screen === "task" && typeof taskId === "string") return { agentId, serverId: shownServerId, taskId };
  return null;
}

function ShownScreenTracker({ onChange }: { onChange: (shown: ShownScreen) => void }) {
  const screen = useSegments().at(-2);
  const { agentId, serverId, taskId } = useGlobalSearchParams<{
    agentId?: string;
    serverId?: string;
    taskId?: string;
  }>();
  useLayoutEffect(
    () => onChange(shownScreen(screen, agentId, serverId, taskId)),
    [onChange, screen, agentId, serverId, taskId],
  );
  return null;
}

function AuthenticatedStack() {
  const pushAnimation = useReducedMotion() ? "fade" : "slide_from_right";
  const pageAnimation = useColorOSPageAnimation().animation ?? pushAnimation;
  const chatAnimation = useSplitLayout() ? "fade" : pushAnimation;
  const splitShown = useSplitLayout() !== null;
  const { t } = useText();
  const background = useThemeColor("background");
  const sheetBackground = String(useCSSVariable("--openbot-bg-sheet") ?? background);
  const chatRouteOptions = ({ route }: { route: { key?: string } }): NativeStackNavigationOptions => {
    const zoom = liveZoomFor(route.key);
    return {
      ...(zoom
        ? {
            animation: zoom.nativeClose ? chatAnimation : "none",
            presentation: "transparentModal" as const,
            contentStyle: { backgroundColor: "transparent" },
          }
        : { animation: chatAnimation, contentStyle: { backgroundColor: background } }),
      fullScreenGestureEnabled: true,
      gestureEnabled: true,
      ...nativeBarOptions,
    };
  };
  const nativeBarOptions = {
    headerShown: isIOS,
    headerBackVisible: false,
    scrollEdgeEffects: { top: "hidden" },
    title: "",
  } as const;
  const largeTitlePage = {
    animation: pageAnimation,
    contentStyle: { backgroundColor: sheetBackground },
    headerTransparent: true,
    scrollEdgeEffects: { top: "hidden", bottom: "soft" },
    title: "",
  } as const;

  const { closeDrawer } = useAppDrawer();
  const [navigationGate] = useState(createChatNavigationGate);
  const shown = useRef<ShownScreen>(null);
  const setShown = useCallback((next: ShownScreen) => {
    shown.current = next;
  }, []);
  const workspace = useMobileWorkspaceReader();
  useEffect(() => screenOpenProbe?.readWorkspace(workspace), [workspace]);
  const showsAgent = useCallback(
    (agentId: string, serverId: string | null) => {
      const current = shown.current;
      if (current?.agentId !== agentId) return false;
      if (serverId === null) return true;
      const state = workspace();
      const shownServer =
        current.serverId ?? findChatAgent(state.agents, agentId, undefined, state.activeServer.id)?.serverId;
      return shownServer === undefined || shownServer === serverId;
    },
    [workspace],
  );
  const showsChat = useCallback(
    (agentId: string, serverId: string | null = null) =>
      showsAgent(agentId, serverId) && shown.current?.taskId === null,
    [showsAgent],
  );
  const showChat = useCallback(
    (agentId: string | null, serverId: string | null = null) => {
      closeDrawer();
      if (agentId !== null && showsChat(agentId, serverId)) return;
      if (router.canDismiss()) router.dismissAll();
      if (agentId === null) return;
      router.push({ pathname: "/chat/[agentId]", params: serverId ? { agentId, serverId } : { agentId } });
    },
    [closeDrawer, showsChat],
  );
  const showThread = useCallback(
    ({ serverId, agentId, taskId }: SideThreadDestination) => {
      closeDrawer();
      const current = shown.current;
      if (current && showsAgent(agentId, serverId)) {
        if (current.taskId === taskId) return;
        if (current.taskId !== null) {
          router.setParams<"/task/[taskId]">({ taskId });
          return;
        }
      } else if (router.canDismiss()) router.dismissAll();
      router.push({ pathname: "/task/[taskId]", params: { serverId, agentId, taskId } });
    },
    [closeDrawer, showsAgent],
  );
  const openFromOutside = useCallback(
    (agentId: string | null, serverId: string | null = null) => whenUnlocked(() => showChat(agentId, serverId)),
    [showChat],
  );
  const openQuickAction = useCallback(
    (target: QuickActionTarget) => {
      if (target.type === "chat") {
        openFromOutside(target.agentId);
        return;
      }
      whenUnlocked(() => {
        if (target.type === "share") {
          shareOpenBot();
          return;
        }
        closeDrawer();
        if (router.canDismiss()) router.dismissAll();
        if (target.type === "routines")
          router.push({ pathname: "/server-routines", params: { serverId: target.serverId } });
        else if (target.type === "support") router.push("/settings/support");
        else requestHomeSearch();
      });
    },
    [closeDrawer, openFromOutside],
  );
  useEffect(() => setQuickActionNavigator(openQuickAction), [openQuickAction]);
  const openShortcutTarget = useCallback(
    (target: ShortcutOpenTarget) => {
      if (target.screen === "chat") {
        if (target.draft)
          requestComposerText({ serverId: target.draft.serverId, agentId: target.agentId, text: target.draft.text });
        openFromOutside(target.agentId, target.draft?.serverId ?? null);
        return;
      }
      if (target.screen === "voice") {
        logShortcutVoice("Shortcut voice open reached the app");
        whenUnlocked(() => startShortcutVoiceCall(target.agentId, target.serverId));
        return;
      }
      whenUnlocked(() => {
        closeDrawer();
        if (router.canDismiss()) router.dismissAll();
        if (target.screen === "settings") router.push("/settings/shortcuts");
      });
    },
    [closeDrawer, openFromOutside],
  );
  useEffect(() => setShortcutNavigator(openShortcutTarget), [openShortcutTarget]);
  useEffect(() => setShareSheetOpener(() => whenUnlocked(() => router.push("/share"))), []);
  useEffect(() => (isAndroid ? watchAndroidShares() : undefined), []);
  const queryClient = useQueryClient();
  const scope = useQueryScope();
  const queryScope = useRef(scope);
  useLayoutEffect(() => {
    queryScope.current = scope;
  }, [scope]);
  const targetSources = useMemo(
    (): OutsideTargetSources => ({
      channels: (serverId) =>
        workspace()
          .channelStore.whenListed(serverId, NOTIFICATION_CHANNEL_WAIT_MS)
          .then((state) => state.channels),
      knownThreads: (serverId, agentId) =>
        queryClient.getQueryData<AgentTasksSnapshot>(queryKeys.agentTasks(queryScope.current, serverId, agentId))
          ?.tasks,
      loadThreads: (serverId, agentId) => {
        if (!workspace().canUseTasks(serverId)) return Promise.resolve([]);
        return queryClient
          .fetchQuery({
            queryKey: queryKeys.agentTasks(queryScope.current, serverId, agentId),
            queryFn: () => workspace().loadAgentTasks(agentId, serverId),
            staleTime: 0,
          })
          .then((snapshot) => snapshot.tasks);
      },
    }),
    [workspace, queryClient],
  );
  const outsideOpens = useRef(0);
  const openTarget = useCallback(
    (target: OutsideTarget | null, chatOpened = false) => {
      outsideOpens.current += 1;
      const order = outsideOpens.current;
      if (!target?.serverId || !target.threadId) {
        openFromOutside(target?.agentId ?? null, target?.serverId ?? null);
        return;
      }
      const { agentId, serverId } = target;
      void outsideDestination(target, targetSources).then((destination) => {
        if (outsideOpens.current !== order) return;
        if (chatOpened && !showsChat(agentId, serverId)) return;
        if (destination.type === "channel") {
          const { channelId, serverId } = destination;
          whenUnlocked(() => {
            closeDrawer();
            if (router.canDismiss()) router.dismissAll();
            router.push({ pathname: "/channel/[channelId]", params: { channelId, serverId } });
          });
          return;
        }
        if (destination.type === "thread") {
          const known = destination;
          whenUnlocked(() => showThread(known));
          return;
        }
        let chatShown = chatOpened;
        if (!chatOpened)
          whenUnlocked(() => {
            chatShown = true;
            showChat(agentId, serverId);
          });
        void sideThreadDestination(target, targetSources, THREAD_LOOKUP_MS).then((thread) => {
          if (!thread || outsideOpens.current !== order) return;
          whenUnlocked(() => {
            if (chatShown && !showsChat(agentId, serverId)) return;
            showThread(thread);
          });
        });
      });
    },
    [targetSources, openFromOutside, showChat, showThread, showsChat, closeDrawer],
  );
  useEffect(() => setLiveActivityNavigator(openTarget), [openTarget]);
  const onScreen = useCallback(
    (target: NotificationTarget) => {
      const current = shown.current;
      if (!current || !showsAgent(target.agentId, target.serverId)) return false;
      return current.taskId === (knownSideThread(target, targetSources)?.taskId ?? null);
    },
    [targetSources, showsAgent],
  );
  const openWorkflow = useCallback(
    ({ serverId, workflowId }: WorkflowTarget) =>
      whenUnlocked(() => {
        closeDrawer();
        if (router.canDismiss()) router.dismissAll();
        router.push({ pathname: "/server-workflows/workflow", params: { serverId, workflowId } });
      }),
    [closeDrawer],
  );
  useNotificationTaps(openTarget, onScreen, openWorkflow);

  return (
    <ChatNavigationGateContext value={navigationGate}>
      <ShownScreenTracker onChange={setShown} />
      <ShortcutVoiceCallStarter openChat={openFromOutside} />
      <Stack
        screenListeners={({ route }) =>
          route.name === "connected"
            ? {
                transitionStart: () => navigationGate.start(),
                transitionEnd: () => navigationGate.finish(),
                focus: () => navigationGate.focus(),
                blur: () => navigationGate.blur(),
              }
            : {
                gestureCancel: () => navigationGate.cancel(),
              }
        }
        screenOptions={(props) => ({
          ...androidBackOptions(props, { glass: true }),
          headerBackButtonDisplayMode: "minimal",
          ...headerFontOptions,
          headerShadowVisible: false,
          headerTransparent: isIOS,
          sheetExpandsWhenScrolledToEdge: false,
          ...(isAndroid && { sheetCornerRadius: 28 }),
        })}
      >
        <Stack.Screen name="connected" options={{ animation: "fade", gestureEnabled: false, title: "" }} />
        <Stack.Screen
          name="rate-app"
          options={{
            presentation: "containedTransparentModal",
            animation: "none",
            gestureEnabled: false,
            headerShown: false,
            contentStyle: { backgroundColor: "transparent" },
          }}
        />
        <Stack.Screen name="chat/[agentId]" options={chatRouteOptions} listeners={liveZoomListeners} />
        <Stack.Screen name="side-question/[agentId]" options={chatRouteOptions} listeners={liveZoomListeners} />
        <Stack.Screen name="task/[taskId]" options={chatRouteOptions} listeners={liveZoomListeners} />
        <Stack.Screen
          name="code-preview/[previewId]"
          options={{
            animation: pageAnimation,
            contentStyle: { backgroundColor: background },
            fullScreenGestureEnabled: false,
            gestureEnabled: true,
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="image-gallery/[galleryId]"
          options={{
            animation: pageAnimation,
            contentStyle: { backgroundColor: background },
            fullScreenGestureEnabled: true,
            gestureEnabled: true,
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="browser/[agentId]"
          options={{
            animation: pageAnimation,
            contentStyle: { backgroundColor: background },
            fullScreenGestureEnabled: false,
            gestureEnabled: true,
            ...nativeBarOptions,
          }}
        />
        <Stack.Screen
          name="browser-tabs/[agentId]"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.6],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="remote-desktop/[serverId]"
          options={{
            animation: pageAnimation,
            contentStyle: { backgroundColor: background },
            fullScreenGestureEnabled: false,
            gestureEnabled: true,
            ...nativeBarOptions,
          }}
        />
        <Stack.Screen
          name="remote-desktop-stats"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.6],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="remote-desktop-help"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="browser-help"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen name="channel/[channelId]" options={chatRouteOptions} listeners={liveZoomListeners} />
        <Stack.Screen
          name="channel-info/[channelId]"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="context-usage/[agentId]"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.6, 0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="channel-actions/[channelId]"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.6],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="add-channel"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="add-agent"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="agent-info/[agentId]"
          options={({ route }) =>
            agentPageFullScreen(route.key)
              ? {
                  contentStyle: { backgroundColor: sheetBackground },
                  headerShown: false,
                  presentation: "transparentModal",
                  animation: pageAnimation,
                }
              : {
                  contentStyle: { backgroundColor: sheetBackground },
                  headerShown: false,
                  scrollEdgeEffects: { top: "hidden", bottom: "soft" },
                  presentation: "formSheet",
                  sheetAllowedDetents: [0.85],
                  sheetGrabberVisible: true,
                }
          }
          listeners={({ route }) => ({
            transitionEnd: (event) => {
              if (event.data?.closing) forgetAgentPage(route.key);
            },
          })}
        />
        <Stack.Screen
          name="install-agent"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: isAndroid ? [0.85] : [1],
            sheetInitialDetentIndex: "last",
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="marketplace-listing"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: isAndroid ? [0.85] : [1],
            sheetInitialDetentIndex: "last",
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="section-form"
          listeners={refocusNameField}
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="library-folders"
          listeners={refocusNameField}
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="thread-rename"
          listeners={refocusNameField}
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="new-task"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="add-server"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="hosted-server"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="hidden-chats"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="deleted-chats"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="server-settings"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen name="server-routines/index" options={largeTitlePage} />
        <Stack.Screen
          name="server-routines/agent-routine"
          options={{
            animation: pageAnimation,
            contentStyle: { backgroundColor: sheetBackground },
            headerStyle: { backgroundColor: isIOS ? "transparent" : sheetBackground },
            headerBlurEffect: "none",
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            title: t("mobile.app.route.routine"),
          }}
        />
        <Stack.Screen
          name="server-routines/channel-routine"
          options={{
            animation: pageAnimation,
            contentStyle: { backgroundColor: sheetBackground },
            headerStyle: { backgroundColor: isIOS ? "transparent" : sheetBackground },
            headerBlurEffect: "none",
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            title: t("mobile.app.route.routine"),
          }}
        />
        <Stack.Screen name="server-tasks" options={largeTitlePage} />
        <Stack.Screen name="server-workflows/index" options={largeTitlePage} />
        <Stack.Screen name="server-workflows/workflow" options={largeTitlePage} />
        <Stack.Screen name="server-workflows/runs" options={largeTitlePage} />
        <Stack.Screen name="server-workflows/run" options={largeTitlePage} />
        <Stack.Screen name="server-workflows/versions" options={largeTitlePage} />
        <Stack.Screen name="server-workflows/version" options={largeTitlePage} />
        <Stack.Screen name="server-workflows/github-events" options={largeTitlePage} />
        <Stack.Screen
          name="workflow-editor"
          options={{
            animation: pageAnimation,
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "card",
            ...(splitShown && { animation: "fade" }),
          }}
        />
        <Stack.Screen name="server-usage/index" options={largeTitlePage} />
        <Stack.Screen name="server-library" options={largeTitlePage} />
        <Stack.Screen name="server-marketplace/index" options={largeTitlePage} />
        <Stack.Screen
          name="share"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="plan-limits"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="message-actions"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.6],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="pinned-messages"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.6, 0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="queued-messages"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="vault-request"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="turn-thinking"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="subagent"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="memory-changes"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
        <Stack.Screen
          name="settings"
          options={{
            contentStyle: { backgroundColor: sheetBackground },
            headerShown: false,
            scrollEdgeEffects: { top: "hidden", bottom: "soft" },
            presentation: "formSheet",
            sheetAllowedDetents: [0.85],
            sheetGrabberVisible: true,
          }}
        />
      </Stack>
    </ChatNavigationGateContext>
  );
}

function AuthenticatedSplit({ children }: PropsWithChildren) {
  const onboarding = useHomeOnboarding();
  const { t } = useText();
  const workspacePage = useNavigationState(shownWorkspacePage);
  return (
    <AdaptiveSplit
      enabled={!onboarding.active}
      compactKey={workspacePage}
      resizeLabel={t("mobile.agent.home.chatListWidth")}
      pane={
        <ChatListPaneProvider>
          <ConnectedScreen variant="pane" />
        </ChatListPaneProvider>
      }
    >
      {children}
    </AdaptiveSplit>
  );
}

export default function AuthenticatedLayout() {
  const { session } = useMobileSession();
  const workspaceKey = session ? `${session.apiUrl}:${session.user.id}` : "signed-out";

  return (
    <MobileWorkspaceProvider key={workspaceKey}>
      <HomeOnboardingProvider>
        <OutboxProvider>
          <AppDrawerShell>
            <QueuedMessagesProvider>
              <AuthenticatedSplit>
                <AuthenticatedStack />
              </AuthenticatedSplit>
              <MermaidRendererHost />
              <AudioWaveformHost />
              <VoiceCallHost />
            </QueuedMessagesProvider>
          </AppDrawerShell>
        </OutboxProvider>
      </HomeOnboardingProvider>
    </MobileWorkspaceProvider>
  );
}
