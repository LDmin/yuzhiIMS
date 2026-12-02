import { keepPreviousData, QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useToast } from "./toast";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 15_000,
    },
  },
});

export { keepPreviousData };

/**
 * 查询失败时提示一次。同一轮失败不重复弹出。
 * @param error 查询错误
 * @param updatedAt 这次失败的时间戳
 * @param fallback 没有错误信息时的文案
 */
export function useLoadError(error: unknown, updatedAt: number, fallback: string) {
  const toast = useToast();
  const seen = useRef(0);
  useEffect(() => {
    if (!error || updatedAt === 0 || seen.current === updatedAt) return;
    seen.current = updatedAt;
    toast.error(error instanceof Error ? error.message : fallback);
  }, [error, updatedAt, fallback, toast]);
}
