# DressApp 管理后台 — 架构解析与用户手册

本文档全面而权威地剖析了 DressApp 管理后台（Admin Panel），梳理了前端仪表盘界面（[Admin.jsx](file:///C:/DressApp_AG/apps/web/src/pages/Admin.jsx)）及其对应的后端 API 逻辑层（[admin.py](file:///C:/DressApp_AG/backend/app/api/v1/admin.py)）。

---

## 1. 概述与核心价值

### 高层概览
DressApp 管理后台是整个平台集中管控、商业化审计、AI 模型配置以及系统诊断的核心中枢。它为管理员提供了一个实时、高保真的全景窗口，用以洞察平台运行状况、二手市场交易量、用户 AI 积分消耗、测试用户组管理以及下游 AI 微服务的性能表现，而无需直接进入终端或数据库命令行。

### 架构流程图
下图清晰展示了前端仪表盘如何与后端服务交互、查询 MongoDB Atlas 数据集合并执行下游健康状态探针：

```mermaid
graph TD
    %% Frontend Layer
    subgraph Frontend [React Web Application]
        UI[Admin.jsx Dashboard]
        API[api.js client]
        UI --> API
    end

    %% Backend Router & Security
    subgraph Backend [FastAPI Backend Service]
        Router[admin.py Router]
        Auth[require_admin Dependency]
        Gateway[llm_gateway.py]
        Activity[provider_activity Tracker]
        
        API -- HTTP GET/POST --> Auth
        Auth --> Router
        Router --> Gateway
        Router --> Activity
    end

    %% Data Storage
    subgraph Storage [MongoDB Atlas M10]
        db_users[(db.users)]
        db_tx[(db.transactions)]
        db_topups[(db.credit_topups)]
        db_listings[(db.listings)]
        db_trends[(db.trend_reports)]
        db_config[(db.config)]
    end

    %% Downstream AI Service
    subgraph AI_Engines [Downstream AI Service]
        Gemini[Google Gemini 3.5 Flash-Lite]
    end

    Router --> db_users
    Router --> db_tx
    Router --> db_topups
    Router --> db_listings
    Router --> db_trends
    Router --> db_config
    
    %% Downstream Probe
    Router -- text('ping') --> Gemini
```

### 核心管理能力
- **实时 KPI 指标监控**：汇总统计活跃用户数、衣橱单品总数、市场在售单品、平台交易手续费、造型师调用量以及已发布的 Trend Scout 趋势报告。
- **安全身份验证**：生产环境访问受到 Google OAuth 鉴权严格保护（校验 `ADMIN_EMAILS`）；遗留的未经身份验证的测试跳过按钮已彻底清除。
- **统一 AI 路由治理**：对支撑造型师、视觉解析、行李箱打包与 Trend Scout 趋势雷达工作流的 **Google Gemini 3.5 Flash-Lite** 网关提供实时诊断与 Ping 连通性验证。
- **市场安全与内容审核**：具备即时查看、暂停或恢复商品刊登以及调整用户权限的完整能力。

---

## 2. 详尽用户操作手册

### 界面视觉布局
管理后台采用清晰明了的多标签页布局，专为高密度信息运维操作深度优化：

```
+-------------------------------------------------------------------------------+
|  DressApp (Admin Console)                              [Return to App]        |
|  ---------------------------------------------------------------------------  |
|  [ Overview ]  [ Providers ]  [ Trend Scout ]  [ Users ]  [ Listings ]  ...   |
+-------------------------------------------------------------------------------+
|  OVERVIEW TAB                                                                 |
|  +------------------+  +------------------+  +------------------+  +-------+  |
|  | Active Users     |  | Closet Inventory |  | Active Listings  |  | Gross |  |
|  | 18 (+2 today)    |  | 340 garments     |  | 8 items listed   |  | $140  |  |
|  +------------------+  +------------------+  +------------------+  +-------+  |
|                                                                               |
|  +-------------------------------------------------------------------------+  |
|  | Downstream Provider Activity (Rolling 200 calls)                        |  |
|  | gemini-flash: 142 calls (0% err, 280ms) | openweather: 38 calls (0%)    |  |
|  +-------------------------------------------------------------------------+  |
+-------------------------------------------------------------------------------+
```

### 核心功能操作指引

#### 1. 概览标签页 (Overview Tab)
- **指标卡片**：展示注册用户数、总衣物数、在售商品数、交易笔数、总交易额（Gross Volume）、平台抽成费用以及造型师活跃度的实时计数器。
- **服务提供方活跃度监控**：针对已连接的 AI 及天气接口的近 200 次调用提供滚动遥测分析，精确追踪调用频次、错误率及延迟基准（中位数与 P95）。

#### 2. 服务商标签页 (Providers Tab)
- **Google Gemini 网关**：展示支撑造型师、视觉解析、行李箱打包与 Trend Scout 管线的原生 `google-genai` SDK（`gemini-3.5-flash-lite`）的配置状态与连接健康度。

#### 3. 用户标签页 (Users Tab)
- **用户档案目录**：支持全文检索，详尽展示用户邮箱、分配角色（`user`、`tester`、`admin`）、当前激活订阅层级（`free`、`manager`、`pro`）、可用积分余额及历史交易记录。
- **角色权限管理**：一键将普通用户提升为管理员，或灵活调整测试人员专属特权。
- **测试用户组识别**：通过直观的视觉徽章高亮显示已纳入免费测试计划的账户。

#### 4. 商品刊登与交易标签页 (Listings & Transactions Tabs)
- **商品状态监控**：按状态筛选刊登物品（`active` 在售、`paused` 暂停、`sold` 已售、`removed` 已下架）。管理员可即刻审核并暂停违规刊登。
- **财务账目审计**：汇总统计总交易流水、平台扣收费用、支付网关通道佣金及卖家最终净结算额。

---

## 3. 技术栈深度剖析与核心机制

### 身份验证与权限管控
- **依赖守卫机制**：API 端点在 `backend/app/api/v1/admin.py` 中强制执行 `require_admin` 依赖项，严格比对调用者 JWT 中的邮箱是否包含在生产环境环境变量 `ADMIN_EMAILS` 白名单中。
- **Google OAuth 深度集成**：生产环境登录流全部接入 Google OAuth（`dressappdeveloper@gmail.com`），坚决杜绝本地硬编码的开发环境跳过逻辑，确保极致安全性。

### 统一 AI 路由架构
- **核心生产引擎**：Google Gemini（`gemini-3.5-flash-lite`）依托 `backend/app/services/llm_gateway.py` 与 `backend/app/services/vision/service.py` 处理线上所有的造型咨询、衣物视觉分析、行李箱规划与 Trend Scout 本地化服务。

### 数据库聚合操作
- **MongoDB Atlas 数据聚合**：
  - 汇总统计所有已完成支付交易的财务总额：
    ```python
    pipeline = [{"$match": {"status": "paid"}}, {"$group": {"_id": None, "gross": {"$sum": "$financial.gross_cents"}}}]
```
  - 统计已确认收款的预付费积分购买充值总额：
    ```python
    topup_pipeline = [{"$match": {"status": "captured"}}, {"$group": {"_id": None, "total": {"$sum": "$amount_cents"}}}]
```
