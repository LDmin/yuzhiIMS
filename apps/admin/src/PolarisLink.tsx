import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { Link as RouterLink } from "react-router-dom";

type PolarisLinkProps = Omit<ComponentPropsWithoutRef<"a">, "href"> & {
  url: string;
  children?: ReactNode;
  external?: boolean;
};

const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * 让 Polaris 的 url/Link 走 react-router，避免侧栏 <a href> 整页刷新。
 */
export function PolarisLink({ children, url = "", external, ...rest }: PolarisLinkProps) {
  if (external || EXTERNAL.test(url)) {
    return (
      <a
        href={url || undefined}
        {...(external ? { target: "_blank", rel: "noopener noreferrer" } : null)}
        {...rest}
      >
        {children}
      </a>
    );
  }

  return (
    <RouterLink to={url} {...rest}>
      {children}
    </RouterLink>
  );
}
