'use client';

import React, { useEffect } from 'react';
import { useNotificationStore } from '@/store/notificationStore';
import { useShallow } from 'zustand/react/shallow';
import { initializePushNotifications } from '@/shared/firebase/messaging';

import { useAuthStore } from '@/store/authStore';

export const useNotifications = () => {
  return useNotificationStore(
    useShallow((state) => ({
      toasts: state.toasts,
      showToast: state.showToast,
      dismissToast: state.dismissToast,
      notifications: state.notifications,
      unreadCount: state.unreadCount,
      totalCount: state.totalCount,
      isLoading: state.isLoading,
      isMarkingAllRead: state.isMarkingAllRead,
      fetchNotifications: state.fetchNotifications,
      fetchUnreadCount: state.fetchUnreadCount,
      markAsRead: state.markAsRead,
      markAllAsRead: state.markAllAsRead,
      addNotification: state.addNotification,
    }))
  );
};

export const NotificationProvider = ({ children }) => {
  const fetchNotifications = useNotificationStore((s) => s.fetchNotifications);
  const clearNotifications = useNotificationStore((s) => s.clearNotifications);
  const accessToken = useAuthStore((s) => s.accessToken);

  useEffect(() => {
    if (accessToken && typeof window !== 'undefined') {
      // 0. Reset to ensure strict isolation between user accounts/sessions
      clearNotifications();

      // 1. Defer initial notification fetch & FCM init briefly so primary page content loads first
      const initTimer = setTimeout(() => {
        fetchNotifications();
        initializePushNotifications().catch((e) =>
          console.error('[NotificationProvider] Failed to init FCM push:', e)
        );
      }, 800);

      // 2. Poll every 30s ONLY when tab is visible (instead of hammering backend every 5s with 2 queries)
      const pollIfVisible = () => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        const { fetchNotifications: poll } = useNotificationStore.getState();
        poll().catch((e) =>
          console.warn('[NotificationProvider] Failed to poll notifications:', e)
        );
      };

      const interval = setInterval(pollIfVisible, 30_000);
      const handleVisibility = () => {
        if (document.visibilityState === 'visible') {
          pollIfVisible();
        }
      };
      document.addEventListener('visibilitychange', handleVisibility);

      return () => {
        clearTimeout(initTimer);
        clearInterval(interval);
        document.removeEventListener('visibilitychange', handleVisibility);
      };
    }
  }, [fetchNotifications, clearNotifications, accessToken]);

  return children;
};
