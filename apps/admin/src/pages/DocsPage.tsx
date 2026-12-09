import { Card, Page } from "@shopify/polaris";
import { XMarkdown } from "@ant-design/x-markdown";
import "@ant-design/x-markdown/themes/light.css";
import { useNavigate } from "react-router-dom";
import { adminHome, currentUser, getToken } from "../api";
import { useI18n } from "../i18n";
import guide from "../docs/system-guide.md?raw";

/**
 * 系统使用说明：公开可读，无需登录。
 */
export function DocsPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const loggedIn = Boolean(getToken() && currentUser());

  return (
    <div className="public-docs-page">
      <Page
        fullWidth
        title={t("admin.docs.title")}
        backAction={
          loggedIn
            ? { content: t("admin.menu.dashboard"), onAction: () => navigate(adminHome(currentUser())) }
            : { content: t("admin.login.title"), onAction: () => navigate("/login") }
        }
      >
        <Card>
          <div className="system-docs-markdown x-markdown-light">
            <XMarkdown content={guide} />
          </div>
        </Card>
      </Page>
    </div>
  );
}
