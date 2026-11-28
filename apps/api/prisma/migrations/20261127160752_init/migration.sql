-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "username" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "display_name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "can_query" BOOLEAN NOT NULL DEFAULT true,
    "can_inbound" BOOLEAN NOT NULL DEFAULT false,
    "can_outbound" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "metadata_fields" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "target" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "field_type" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "options" JSONB,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "description" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "metadata_values" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "field_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    CONSTRAINT "metadata_values_field_id_fkey" FOREIGN KEY ("field_id") REFERENCES "metadata_fields" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "metadata_values_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "item_groups" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "items" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "abc_class" TEXT NOT NULL,
    "unit_cost" DECIMAL NOT NULL,
    "uom" TEXT NOT NULL DEFAULT '件',
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "item_images" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "item_images_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "item_suppliers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "supplier_id" TEXT NOT NULL,
    "lead_time_days" INTEGER NOT NULL,
    "moq" DECIMAL NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "item_suppliers_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "item_suppliers_supplier_id_fkey" FOREIGN KEY ("supplier_id") REFERENCES "suppliers" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "item_group_members" (
    "item_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,

    PRIMARY KEY ("item_id", "group_id"),
    CONSTRAINT "item_group_members_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "item_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "item_groups" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "planning_policies" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "service_level" DECIMAL NOT NULL,
    "order_cycle_days" INTEGER NOT NULL,
    "lead_time_days" INTEGER NOT NULL,
    "forecast_interval" TEXT NOT NULL,
    "forecast_method" TEXT NOT NULL,
    "alpha" DECIMAL NOT NULL,
    "beta" DECIMAL NOT NULL,
    "moving_window" INTEGER NOT NULL DEFAULT 3,
    "order_cost" DECIMAL NOT NULL,
    "carrying_cost_rate" DECIMAL NOT NULL,
    "annual_demand_override" DECIMAL,
    CONSTRAINT "planning_policies_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "seasonal_indices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "group_id" TEXT NOT NULL,
    "season_key" INTEGER NOT NULL,
    "index_value" DECIMAL NOT NULL,
    CONSTRAINT "seasonal_indices_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "item_groups" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "event_indices" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "period_start" DATETIME NOT NULL,
    "name" TEXT NOT NULL,
    "index_value" DECIMAL NOT NULL,
    CONSTRAINT "event_indices_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "demand_periods" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "period_start" DATETIME NOT NULL,
    "actual_demand" DECIMAL NOT NULL,
    "sales_qty" DECIMAL NOT NULL,
    "stockout_flag" BOOLEAN NOT NULL DEFAULT false,
    "one_time_flag" BOOLEAN NOT NULL DEFAULT false,
    "return_qty" DECIMAL NOT NULL DEFAULT 0,
    "covariate" DECIMAL,
    CONSTRAINT "demand_periods_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "forecast_runs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "forecast_runs_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "forecast_points" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "run_id" TEXT NOT NULL,
    "period_start" DATETIME NOT NULL,
    "is_future" BOOLEAN NOT NULL DEFAULT false,
    "actual_d" DECIMAL,
    "n" DECIMAL,
    "b" DECIMAL,
    "g" DECIMAL,
    "t" DECIMAL,
    "a" DECIMAL,
    "s" DECIMAL NOT NULL,
    "e" DECIMAL NOT NULL,
    "f" DECIMAL,
    "error_pct" DECIMAL,
    CONSTRAINT "forecast_points_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "forecast_runs" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "planning_snapshots" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "item_id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "sigma" DECIMAL NOT NULL,
    "service_level" DECIMAL NOT NULL,
    "asl" DECIMAL NOT NULL,
    "z" DECIMAL NOT NULL,
    "safety_stock" DECIMAL NOT NULL,
    "lead_time_demand" DECIMAL NOT NULL,
    "reorder_point" DECIMAL NOT NULL,
    "annual_demand" DECIMAL NOT NULL,
    "order_cost" DECIMAL NOT NULL,
    "carrying_cost" DECIMAL NOT NULL,
    "eoq" DECIMAL NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "planning_snapshots_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "planning_snapshots_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "forecast_runs" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "inventory_balances" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "warehouse_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "on_hand" DECIMAL NOT NULL DEFAULT 0,
    "allocated" DECIMAL NOT NULL DEFAULT 0,
    "in_transit" DECIMAL NOT NULL DEFAULT 0,
    CONSTRAINT "inventory_balances_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inventory_balances_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "stock_documents" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "doc_no" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "note" TEXT,
    "created_by_id" TEXT,
    "conversation_id" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_documents_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_documents_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "stock_document_lines" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "document_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "qty" DECIMAL NOT NULL,
    CONSTRAINT "stock_document_lines_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "stock_documents" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "stock_document_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "inventory_transactions" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "document_id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "qty_delta" DECIMAL NOT NULL,
    "on_hand_after" DECIMAL NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_transactions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "stock_documents" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "inventory_transactions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ai_conversations" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_conversations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ai_messages" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversation_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ai_files" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "stored_name" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_files_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ai_tool_calls" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversation_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "arguments" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ai_tool_calls_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "ai_conversations" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "metadata_fields_target_code_key" ON "metadata_fields"("target", "code");

-- CreateIndex
CREATE UNIQUE INDEX "metadata_values_field_id_item_id_key" ON "metadata_values"("field_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_code_key" ON "suppliers"("code");

-- CreateIndex
CREATE UNIQUE INDEX "item_groups_code_key" ON "item_groups"("code");

-- CreateIndex
CREATE UNIQUE INDEX "items_sku_key" ON "items"("sku");

-- CreateIndex
CREATE INDEX "item_images_item_id_idx" ON "item_images"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "item_suppliers_item_id_supplier_id_key" ON "item_suppliers"("item_id", "supplier_id");

-- CreateIndex
CREATE UNIQUE INDEX "planning_policies_item_id_key" ON "planning_policies"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "seasonal_indices_group_id_season_key_key" ON "seasonal_indices"("group_id", "season_key");

-- CreateIndex
CREATE UNIQUE INDEX "event_indices_item_id_period_start_key" ON "event_indices"("item_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "demand_periods_item_id_period_start_key" ON "demand_periods"("item_id", "period_start");

-- CreateIndex
CREATE INDEX "forecast_points_run_id_period_start_idx" ON "forecast_points"("run_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "planning_snapshots_run_id_key" ON "planning_snapshots"("run_id");

-- CreateIndex
CREATE INDEX "planning_snapshots_item_id_created_at_idx" ON "planning_snapshots"("item_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_balances_warehouse_id_item_id_key" ON "inventory_balances"("warehouse_id", "item_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_documents_doc_no_key" ON "stock_documents"("doc_no");

-- CreateIndex
CREATE INDEX "inventory_transactions_item_id_created_at_idx" ON "inventory_transactions"("item_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_files_user_id_idx" ON "ai_files"("user_id");
