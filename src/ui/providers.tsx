"use client";
import { MotionConfig } from "motion/react";
import { Direction } from "radix-ui";
import type { ReactNode } from "react";
import { ToastProvider } from "./overlays";
import { PreferencesProvider, type TextSize, type Theme } from "./preferences";

export const Providers = ({ children, theme, size }: { children: ReactNode; theme: Theme; size: TextSize }) => (
  <Direction.Provider dir="rtl">
    <MotionConfig reducedMotion="user">
      <PreferencesProvider theme={theme} size={size}>
        <ToastProvider>{children}</ToastProvider>
      </PreferencesProvider>
    </MotionConfig>
  </Direction.Provider>
);
