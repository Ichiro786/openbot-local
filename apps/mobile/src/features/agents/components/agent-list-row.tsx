import { markdownPreviewText } from "@openbot/contracts/markdown-preview-text";
import { type Href, Link } from "expo-router";
import { Typography } from "heroui-native";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { View, type ViewInstance } from "react-native";
import Animated from "react-native-reanimated";
import { useAgentChatPreview } from "@/features/agents/components/agent-chat-preview";
import { AgentAndroidMenu, AgentContextMenuLink } from "@/features/agents/components/agent-context-menu";
import { AgentPinSwipeRow } from "@/features/agents/components/agent-pin-swipe-row";
import { AgentUnreadBadge } from "@/features/agents/components/agent-unread-badge";
import { AgentWaitBadge, AgentWaitChip, agentListStateLabel } from "@/features/agents/components/agent-wait-badge";
import { AgentWorkingBadge } from "@/features/agents/components/agent-working-badge";
import { BloubAvatar } from "@/features/agents/components/bloub-avatar";
import { AgentDragPreview, useChatDrag, useHoldMenu } from "@/features/agents/components/chat-drag";
import { ChatLinkPressable } from "@/features/agents/components/chat-link-pressable";
import { useChatRowBackground } from "@/features/agents/components/chat-list-pane-context";
import { CHAT_ROW_AVATAR_SIZE, ChatRowHeading, ChatRowTime } from "@/features/agents/components/chat-row";
import { useChatRowDormant } from "@/features/agents/components/chat-row-activation";
import { useAgentChatPrefetch } from "@/features/agents/components/use-agent-chat-prefetch";
import { useChatFolderPinMark } from "@/features/agents/components/use-chat-folder-pin";
import { useChatPinToggle } from "@/features/agents/components/use-chat-pin-toggle";
import { agentOpenHref, useAgentOpenThread } from "@/features/agents/components/use-waiting-thread";
import { useWaitingChannel, waitingChannelHref } from "@/features/channels/components/use-waiting-channel";
import {
  agentListWaitReason,
  useAgentListActivity,
  useAgentListUnreadCount,
  useAgentListUnreadThreadCount,
} from "@/features/workspace/components/use-agent-activity";
import { type MobileAgent, useMobileWorkspaceSelector } from "@/features/workspace/context/mobile-workspace-context";
import { agentActivityMood, type MobileAgentActivity } from "@/features/workspace/model/agent-activity";
import { canToggleChatPin } from "@/features/workspace/model/agent-pins";
import { isAndroid, longPressDelay } from "@/shared/lib/platform";
import { useText } from "@/shared/lib/text";
import { lineDirectionStyle } from "@/shared/lib/text-direction";
import { typeScale } from "@/shared/lib/type-scale";
import { registerZoomAvatar } from "@/shared/motion/liveZoom";
import { RowPressHighlight, rowPressStyle } from "@/shared/motion/RowPress";
import { useColorOSMotion } from "@/shared/motion/useColorOSMotion";

function agentRowHref(
  agent: MobileAgent,
  waitingChannelId: string | undefined,
  waitingThreadTaskId: string | null,
  activity: MobileAgentActivity | undefined,
): Href {
  if (waitingChannelId && activity) return waitingChannelHref(waitingChannelId, agent.serverId, agent.id, activity);
  return agentOpenHref(agent, waitingThreadTaskId);
}

interface AgentListRowProps {
  agent: MobileAgent;
  leftInset?: number;
  rightInset?: number;
}

export const AgentListRow = memo(function AgentListRow({ agent, leftInset = 20, rightInset = 20 }: AgentListRowProps) {
  const { t } = useText();
  const background = useChatRowBackground(agent.id);
  const pinBlocked = useMobileWorkspaceSelector(
    ({ pinnedAgentIds, pinnedChannelIds }) => !canToggleChatPin(pinnedAgentIds, pinnedChannelIds, agent.id),
  );
  const { toggleAgentPin } = useChatPinToggle();
  const folderPinned = useChatFolderPinMark(agent.serverId, "agent", agent.id);
  const dormant = useChatRowDormant(`agent:${agent.id}`);
  const [menuKey, setMenuKey] = useState(0);
  const drag = useChatDrag("row", () => ({
    chat: { kind: "agent", id: agent.id },
    pinned: false,
    name: agent.name,
    preview: <AgentDragPreview agent={agent} />,
  }));
  const holdMenu = useHoldMenu(drag, () => setMenuKey((key) => key + 1));
  const agentChatPreview = useAgentChatPreview(agent);
  const activity = useAgentListActivity(agent.id);
  const waitingChannel = useWaitingChannel(activity, agent.serverId);
  const lastMessage = useMemo(() => markdownPreviewText(agent.preview), [agent.preview]);
  const unreadCount = useAgentListUnreadCount(agent.id);
  const unreadThreads = useAgentListUnreadThreadCount(agent.id);
  const unreadTotal = unreadCount + unreadThreads;
  const waitReason = agentListWaitReason(activity);
  const { enabled: colorOS, reduceMotion } = useColorOSMotion();
  const mood = agentActivityMood(activity);
  const { taskId: openThreadTaskId, unreadInThreads } = useAgentOpenThread(agent, activity, unreadCount, unreadThreads);
  const previewLine = waitingChannel
    ? t("mobile.chat.channelWork.waiting", { channel: waitingChannel.name })
    : unreadInThreads
      ? t("mobile.agent.list.unreadThreads", { count: unreadThreads })
      : lastMessage;
  const opensMainChat = !waitingChannel && !openThreadTaskId;
  const openHref = agentRowHref(agent, waitingChannel?.id, openThreadTaskId, activity);
  const prefetchChat = useAgentChatPrefetch(agent.id, agent.serverId, opensMainChat);
  const chatId = waitingChannel?.id ?? openThreadTaskId ?? agent.id;
  const bloub = (
    <BloubAvatar
      agentId={agent.id}
      serverId={agent.serverId}
      hue={agent.avatarHue}
      color={agent.avatarColor}
      seed={agent.avatarSeed}
      avatarUrl={agent.avatarUrl}
      size={CHAT_ROW_AVATAR_SIZE}
      animateIdle={false}
      rings
      thinkingDots={false}
      activityMood={mood}
    />
  );
  const waitBadge = waitReason ? (
    <AgentWaitBadge reason={waitReason} />
  ) : mood === "working" ? (
    <AgentWorkingBadge avatarSize={CHAT_ROW_AVATAR_SIZE} ringColor={background} still={dormant} />
  ) : unreadTotal > 0 ? (
    <AgentUnreadBadge count={unreadTotal} avatarSize={CHAT_ROW_AVATAR_SIZE} ringColor={background} />
  ) : null;
  // OpenBot Local: register this row's avatar so a closing chat morphs onto it (land-on-blob, PR #39/#41).
  // Upstream 1.4.14 removed AgentPinAvatar from rows; the rect is measured here instead.
  const avatarRef = useRef<ViewInstance>(null);
  useEffect(
    () =>
      registerZoomAvatar(chatId, (done) => {
        avatarRef.current?.measureInWindow((x, y, width, height) => done({ x, y, width, height }));
      }),
    [chatId],
  );
  const avatar = (
    <View ref={avatarRef} collapsable={false} style={{ width: CHAT_ROW_AVATAR_SIZE, height: CHAT_ROW_AVATAR_SIZE }}>
      {bloub}
      {waitBadge}
    </View>
  );
  const openLabel = agent.title.trim()
    ? t("mobile.agent.list.openWithTitle", { name: agent.name, title: agent.title.trim() })
    : t("mobile.agent.list.open", { name: agent.name });

  const row = (
    <ChatLinkPressable
      chatId={chatId}
      prefetchServerId={waitingChannel ? undefined : agent.serverId}
      accessibilityLabel={
        folderPinned
          ? `${agentListStateLabel(t, openLabel, waitReason, unreadTotal, unreadInThreads)}, ${t("mobile.agent.pin.pinnedInFolder")}`
          : agentListStateLabel(t, openLabel, waitReason, unreadTotal, unreadInThreads)
      }
      accessibilityRole="button"
      accessibilityActions={[{ name: "pin", label: t("mobile.agent.pin.pinNamed", { name: agent.name }) }]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "pin") toggleAgentPin(agent.id);
      }}
      className="w-full"
      onPressIn={opensMainChat ? agentChatPreview.onPressIn : undefined}
      onOpen={prefetchChat}
      delayLongPress={longPressDelay}
      onLongPress={holdMenu.onLongPress}
      onPressOut={holdMenu.onPressOut}
    >
      {({ pressed }) => (
        <Animated.View
          className="min-h-17 w-full flex-row items-center gap-3.5 py-1"
          style={[
            { backgroundColor: background, paddingLeft: leftInset, paddingRight: rightInset },
            colorOS ? rowPressStyle(pressed, reduceMotion) : { opacity: pressed ? 0.58 : 1 },
          ]}
        >
          {colorOS ? <RowPressHighlight pressed={pressed} /> : null}
          {avatar}
          <View className="min-w-0 flex-1 gap-0.5">
            <ChatRowHeading
              name={agent.name}
              title={agent.title.trim()}
              folderPinned={folderPinned}
              trailing={waitReason ? <AgentWaitChip reason={waitReason} /> : <ChatRowTime label={agent.updatedLabel} />}
            />
            <Typography.Paragraph
              className="text-text-secondary"
              numberOfLines={1}
              style={[typeScale.chatDetail, lineDirectionStyle(previewLine)]}
            >
              {previewLine}
            </Typography.Paragraph>
          </View>
          {agentChatPreview.measurer}
        </Animated.View>
      )}
    </ChatLinkPressable>
  );
  return (
    <AgentPinSwipeRow
      agentName={agent.name}
      pinBlocked={pinBlocked}
      onPin={(withHaptic) => toggleAgentPin(agent.id, { haptic: withHaptic })}
      drag={drag}
      dormant={dormant}
    >
      {isAndroid ? (
        <View>
          <Link href={openHref} asChild>
            <Link.Trigger>{row}</Link.Trigger>
          </Link>
          {menuKey > 0 ? <AgentAndroidMenu key={menuKey} agent={agent} onClose={() => setMenuKey(0)} /> : null}
        </View>
      ) : (
        <AgentContextMenuLink
          agent={agent}
          href={openHref}
          preview={opensMainChat ? agentChatPreview.preview : null}
          dormant={dormant}
        >
          {row}
        </AgentContextMenuLink>
      )}
    </AgentPinSwipeRow>
  );
});
