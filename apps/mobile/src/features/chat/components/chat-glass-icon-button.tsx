import { type GlassColorScheme, GlassView } from "expo-glass-effect";
import type { PropsWithChildren } from "react";
import { type AccessibilityValue, Pressable, View, type ViewStyle } from "react-native";
import Animated, { type CSSTransitionProperties, cubicBezier } from "react-native-reanimated";
import { GlassButton, type GlassPress } from "@/shared/glass/GlassButton";
import { isAndroid } from "@/shared/lib/platform";
import { useColorOSMotion } from "@/shared/motion/useColorOSMotion";

const FADE: CSSTransitionProperties = {
  transitionProperty: "opacity",
  transitionDuration: 200,
  transitionTimingFunction: cubicBezier(0.23, 1, 0.32, 1),
};

interface ChatGlassButtonProps extends PropsWithChildren {
  accessibilityLabel: string;
  accessibilityValue?: AccessibilityValue;
  className?: string;
  colorScheme?: GlassColorScheme;
  disabled?: boolean;
  fallbackBackground: ViewStyle["backgroundColor"];
  height?: number;
  hidden?: boolean;
  liquidGlassAvailable: boolean;
  onPress: () => void;
  width?: number;
  /** Build 11 (ColorOS): `band` when a `GlassBand` blur lies behind this button. */
  glassMaterial?: "solid" | "band";
  /** Build 11 (ColorOS): shared press values for a `GlassBand` mask. */
  press?: GlassPress;
  /** Build 11.3 motion B3 (ColorOS glass only): runs on press-in. */
  onPressIn?: () => void;
}

export function ChatGlassButton({
  accessibilityLabel,
  accessibilityValue,
  children,
  className = "flex-1 flex-row items-center justify-center",
  colorScheme,
  disabled = false,
  fallbackBackground,
  height = 48,
  hidden,
  liquidGlassAvailable,
  onPress,
  onPressIn,
  width,
  glassMaterial = "solid",
  press,
}: ChatGlassButtonProps) {
  const colorOS = useColorOSMotion().enabled && isAndroid && !liquidGlassAvailable;
  if (colorOS) {
    // Build 11: the Notes glass. A 40 dp glass in the button's own box (48 dp), so layouts keep
    // their size and the box is the touch target.
    const inset = height >= 44 ? 4 : 0;
    return (
      <Animated.View
        pointerEvents={hidden ? "none" : "auto"}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
        style={{
          height,
          width,
          alignItems: "center",
          justifyContent: "center",
          opacity: hidden ? 0 : disabled ? 0.45 : 1,
          ...FADE,
        }}
      >
        <GlassButton
          variant={width === height ? "circle" : "pill"}
          size={height - inset * 2}
          width={width === undefined ? undefined : width - inset * 2}
          material={glassMaterial}
          press={press}
          accessibilityLabel={accessibilityLabel}
          accessibilityValue={accessibilityValue}
          disabled={disabled || hidden}
          hitSlop={inset + 4}
          onPress={onPress}
          onPressIn={onPressIn}
          contentPadding={width === undefined ? 4 : 0}
        >
          <View className={className}>{children}</View>
        </GlassButton>
      </Animated.View>
    );
  }
  return (
    <GlassView
      glassEffectStyle={{
        style: liquidGlassAvailable && !hidden ? "regular" : "none",
        animate: true,
        animationDuration: 0.2,
      }}
      colorScheme={colorScheme}
      isInteractive={liquidGlassAvailable && !disabled && !hidden}
      pointerEvents={hidden ? "none" : "auto"}
      style={{
        backgroundColor: "transparent",
        borderCurve: "continuous",
        borderRadius: height / 2,
        height,
        overflow: "hidden",
        opacity: disabled ? 0.45 : 1,
        width,
      }}
    >
      {liquidGlassAvailable ? null : (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: fallbackBackground,
            opacity: hidden ? 0 : 1,
            ...FADE,
          }}
        />
      )}
      <Pressable
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={accessibilityValue}
        accessibilityElementsHidden={hidden}
        importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        className={className}
        hitSlop={4}
        style={({ pressed }) => ({ opacity: pressed ? 0.55 : 1 })}
        onPress={onPress}
      >
        {hidden === undefined ? (
          children
        ) : (
          <Animated.View style={{ opacity: hidden ? 0 : 1, ...FADE }}>{children}</Animated.View>
        )}
      </Pressable>
    </GlassView>
  );
}

export function ChatGlassLabel({
  children,
  colorScheme,
  fallbackBackground,
  height = 48,
  hidden,
  interactive = false,
  liquidGlassAvailable,
}: Pick<
  ChatGlassButtonProps,
  "children" | "colorScheme" | "fallbackBackground" | "height" | "hidden" | "liquidGlassAvailable"
> & { interactive?: boolean }) {
  const touchable = interactive && !hidden;
  return (
    <GlassView
      glassEffectStyle={{
        style: liquidGlassAvailable && !hidden ? "regular" : "none",
        animate: true,
        animationDuration: 0.2,
      }}
      colorScheme={colorScheme}
      isInteractive={false}
      pointerEvents={touchable ? "auto" : "none"}
      accessibilityElementsHidden={interactive && hidden}
      importantForAccessibility={interactive && hidden ? "no-hide-descendants" : "auto"}
      style={{
        backgroundColor: "transparent",
        borderCurve: "continuous",
        borderRadius: height / 2,
        alignSelf: interactive ? "stretch" : undefined,
        height,
        justifyContent: "center",
        overflow: "hidden",
        paddingHorizontal: interactive ? 0 : 16,
      }}
    >
      {liquidGlassAvailable ? null : (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: fallbackBackground,
            opacity: hidden ? 0 : 1,
            ...FADE,
          }}
        />
      )}
      <Animated.View pointerEvents="box-none" style={{ opacity: hidden ? 0 : 1, ...FADE }}>
        {children}
      </Animated.View>
    </GlassView>
  );
}

export function ChatGlassIconButton(props: Omit<ChatGlassButtonProps, "className" | "height" | "width">) {
  return <ChatGlassButton {...props} width={48} />;
}
