window.__ModuleLoader__.load({
  id: '@finance-agent/console',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useCallback, useEffect, useMemo, useState } = React;
    const PANEL_ID = 'finance-agent-console';
    const NS = 'financeAgent.console';

    // English copy keyed by the Chinese source string. The DSH locale service
    // returns the key itself when the active locale is Chinese, so only the
    // English dictionary is registered; other locales fall back to English.
    const EN = {
      '财务工作台': 'Finance Console',
      '实例 {root}': 'Instance {root}',
      '时区 {timezone}': 'Timezone {timezone}',
      '加载中…': 'Loading…',
      '选择租户': 'Select tenant',
      '刷新': 'Refresh',

      'Agent 模块': 'Agent Modules',
      '工作日志': 'Run Logs',
      '知识库': 'Knowledge Base',
      '需求与 RSI': 'Requirements & RSI',
      '治理看板': 'Governance Board',

      '数据': 'Data',
      '分析': 'Analysis',
      '治理': 'Governance',
      '知识': 'Knowledge',
      '复核': 'Review',
      '主题': 'Themes',
      '强化': 'RSI',
      '模块': 'Module',

      '数据 Agent': 'Data Agent',
      '财务分析 Agent': 'Financial Analyst Agent',
      '治理 Agent': 'Governance Agent',
      '知识整理 Agent': 'Knowledge Curator Agent',
      '分析主题与方法 Agent': 'Analysis Themes & Methods Agent',
      '复核 Agent': 'Review Agent',
      '自我强化 Agent': 'Self-Improvement Agent',
      '抽取、清洗、Golden Truth、质量门与指标表管道': 'Extract, clean, Golden Truth, quality gates and metric table pipeline',
      '读契约、取数、移动分析与报告': 'Read contracts, fetch data, movement analysis and reports',
      '每日治理审计，刷新质量门/反馈/工单/成本看板': 'Daily governance audit; refreshes quality gates, feedback, tickets and cost board',
      '每日整理业务实体与关系图谱，校验引用与冲突并输出知识图谱整理日志': 'Curates the business entity and relationship graph daily, validates references and conflicts and outputs knowledge graph logs',
      '维护分析主题与分析方法目录：引用校验、覆盖缺口与每日目录审计': 'Maintains the analysis theme/method catalog: reference validation, coverage gaps and daily catalog audit',
      '每日复核调度任务执行情况，异常时自动补跑': 'Reviews daily scheduled runs and automatically reruns on anomalies',
      '每日总结用户需求、会话与各 Agent 的 Skill/工具使用，输出自我强化建议': "Summarizes daily user requirements, sessions and each Agent's Skill/tool usage, and outputs self-improvement proposals",

      '每日调度': 'Daily schedule',
      '手动触发': 'Manual',
      '统一入口': 'Unified entry',
      '工具调用': 'Tool calls',
      '复核补跑': 'Review rerun',
      '成功': 'Succeeded',
      '失败': 'Failed',
      '运行中': 'Running',
      '跳过': 'Skipped',
      '已阻断': 'Blocked',
      '未知': 'Unknown',

      '复核日期 {date}': 'Review date {date}',
      '结论：通过': 'Verdict: pass',
      '结论：有异常': 'Verdict: issues found',
      '自动补跑 {count}': 'Auto reruns {count}',
      '未解决 {count}': 'Unresolved {count}',
      '总结日期 {date}': 'Summary date {date}',
      '需求 {count}': 'Requirements {count}',
      '会话 {count}': 'Sessions {count}',
      '建议 {count}': 'Proposals {count}',
      '租户': 'Tenant',
      '{tenant} · 管道失败': '{tenant} · Pipeline failed',
      '幂等跳过': 'Idempotent skip',
      '管道完成': 'Pipeline done',
      '{tenant} · {state}': '{tenant} · {state}',
      '{tenant} · 分析失败': '{tenant} · Analysis failed',
      '{tenant} · 看板失败': '{tenant} · Board failed',
      '{tenant} · 质量门 {passed}/{total}': '{tenant} · Gates {passed}/{total}',
      '{tenant} · 整理失败': '{tenant} · Curation failed',
      '{tenant} · {files} 文件 · 草稿 {drafts}': '{tenant} · {files} files · {drafts} drafts',
      '完成': 'Done',
      '未完成': 'Incomplete',

      '{name} 已{state}': '{name} {state}',
      '停用': 'disabled',
      '启用': 'enabled',
      '切换失败：{message}': 'Toggle failed: {message}',
      '{name} 已运行完成（{status}）': '{name} finished ({status})',
      '{name} 未运行：{reason}': '{name} did not run: {reason}',
      '运行失败：{message}': 'Run failed: {message}',
      '草稿 {id} 已拒绝': 'Draft {id} rejected',
      '草稿 {id} 已确认': 'Draft {id} confirmed',
      '草稿未应用：{reason}{conflicts}': 'Draft not applied: {reason}{conflicts}',
      '操作失败：{message}': 'Operation failed: {message}',
      '错误：{message}': 'Error: {message}',
      '关闭提示': 'Dismiss',

      '{name} 启用开关': '{name} enable switch',
      '未启用': 'Disabled',
      '运行状态': 'Run status',
      '空闲': 'Idle',
      '最近一次运行': 'Latest run',
      '暂无运行记录': 'No runs yet',
      '运行中…': 'Running…',
      '立即运行': 'Run now',
      '打开会话': 'Open session',

      '全部': 'All',
      '可在 Agent 模块页点击「立即运行」或等待每日调度。': 'Click “Run now” on the Agent Modules tab or wait for the daily schedule.',
      '耗时 {duration}': 'Duration {duration}',
      '错误': 'Error',
      '执行摘要': 'Run summary',
      '产出': 'Outputs',
      '本次运行没有附加详情。': 'This run has no extra details.',

      '知识整理模块已停用：每日知识摘要与草稿确认已关闭，仅可查看历史知识。': 'Knowledge curation module is disabled: daily digest and draft confirmation are off; history remains viewable.',
      '知识文件': 'Knowledge files',
      '{count} 个': '{count}',
      '暂无知识文件': 'No knowledge files',
      '待确认草稿': 'Pending drafts',
      '暂无待确认草稿': 'No pending drafts',
      '知识整理 Agent 只写入未信任草稿，等待人工确认。': 'The Knowledge Curator only writes untrusted drafts that wait for human confirmation.',
      '未信任草稿': 'Untrusted draft',
      '来源：{source}': 'Source: {source}',
      '确认应用到知识库': 'Apply to knowledge base',
      '拒绝': 'Reject',
      '分析主题': 'Analysis themes',
      '暂无分析主题': 'No analysis themes',
      '在 knowledge/themes/analysis-themes.yml 登记业务分析场景。': 'Register business analysis scenarios in knowledge/themes/analysis-themes.yml.',
      '已落地': 'Implemented',
      '规划中': 'Planned',
      '方法': 'Methods',
      '缺失方法 {methods}': 'Missing methods {methods}',
      '、': ', ',
      '分析方法': 'Analysis methods',
      '暂无分析方法': 'No analysis methods',
      '被主题引用': 'Used by themes',
      '未被任何主题引用': 'Not referenced by any theme',
      '每日知识摘要': 'Daily knowledge digest',
      '{count} 份': '{count}',
      '暂无知识摘要': 'No knowledge digest',
      '每日 07:30 由知识整理 Agent 自动生成。': 'Generated daily at 07:30 by the Knowledge Curator Agent.',
      'Golden Truth 登记': 'Golden Truth registry',
      '展开登记内容': 'Expand registry content',

      '主题缺口': 'Theme gap',
      '重复需求': 'Repeated request',
      '方法未用': 'Unused method',
      '目录断链': 'Broken catalog ref',
      '模块闲置': 'Idle module',
      '工具失败': 'Tool failures',
      '用户需求': 'User requirements',
      '{date} 记录': '{date} records',
      '尚无记录': 'No records yet',
      '会话': 'Sessions',
      '活跃模块 {count}': 'Active modules {count}',
      '失败 {count}': 'Failures {count}',
      '自我强化建议': 'Self-improvement proposals',
      '{date} 总结': '{date} summary',
      '每日 08:30 自动生成': 'Generated daily at 08:30',
      '用户需求记录': 'User requirements',
      '{count} 条': '{count}',
      '暂无用户需求记录': 'No user requirements yet',
      '在任意会话中向 Agent 提问后，RSI 会自动记录需求原文（已脱敏）。': 'RSI automatically records redacted requirement text after you ask an Agent in any session.',
      '（空）': '(empty)',
      '第 {turn} 轮': 'Turn {turn}',
      '各 Agent 功能使用': 'Agent feature usage',
      '暂无使用数据': 'No usage data',
      '未使用': 'Unused',
      '{count} 会话': '{count} sessions',
      '工具 {count}': 'Tools {count}',
      '分派': 'Dispatches',
      '暂无自我强化建议': 'No self-improvement proposals',
      '每日 08:30 由 RSI Agent 汇总需求、会话与 Skill/工具使用后生成。': 'Generated daily at 08:30 by the RSI Agent from requirements, sessions and Skill/tool usage.',
      '原因：{reason}': 'Reason: {reason}',
      '建议：{action}': 'Suggestion: {action}',
      '证据': 'Evidence',
      '每日 RSI 报告': 'Daily RSI reports',
      '自我强化模块已停用：每日 RSI 总结与建议生成已关闭，仅可查看历史记录。': 'Self-improvement module is disabled: daily RSI summaries and proposals are off; history remains viewable.',

      '治理模块已停用：每日治理审计与看板刷新已暂停，以下为最近一次快照。': 'Governance module is disabled: daily audits and board refreshes are paused; below is the latest snapshot.',
      '质量门': 'Quality gates',
      '/ {total} 通过': '/ {total} passed',
      '阻断 {count}': 'Blocked {count}',
      '反馈与工单': 'Feedback & tickets',
      '条反馈': 'feedback items',
      '工单 {count}': 'Tickets {count}',
      '待确认草稿 {count}': 'Pending drafts {count}',
      '知识资产': 'Knowledge assets',
      '个知识文件': 'knowledge files',
      '成本可见性': 'Cost visibility',
      '已配价金额': 'Priced amount',
      '未配价事件 {count}': 'Unpriced events {count}',
      '存在 {count} 项阻断失败的质量门，请先处理后再放行。': '{count} blocking quality gates failed; resolve them before release.',
      '查看': 'View',
      '最新移动分析': 'Latest movement analysis',
      '锚点 {anchor}': 'Anchor {anchor}',
      '基期 {base}': 'Base {base}',
      '收入': 'Revenue',
      '毛利率': 'Gross margin',
      '闭合失败': 'Closure failures',
      '打开只读报告': 'Open read-only report',
      '暂无移动分析结果': 'No movement analysis yet',
      '等待分析 Agent 每日 06:30 运行，或在模块页手动触发。': 'Waiting for the Analyst Agent daily run at 06:30, or trigger it manually on the Agent Modules tab.',
      '每日复核': 'Daily review',
      '通过': 'Pass',
      '有异常': 'Issues',
      '正常': 'OK',
      '异常': 'Issue',
      '查看复核详情': 'View review details',
      '暂无复核记录': 'No review records',
      '每日 08:00 由复核 Agent 自动执行。': 'Run daily at 08:00 by the Review Agent.',
      '最近审计': 'Recent audit',
      '暂无审计记录': 'No audit records',
      '反馈与工单明细': 'Feedback & ticket details',
      '最近反馈（{count}）': 'Latest feedback ({count})',
      '成本明细（{count}）': 'Cost details ({count})',

      '启用模块': 'Enabled modules',
      '可独立开关的 Agent 模块': 'Independently toggleable agent modules',
      '当前正在执行的任务': 'Tasks currently executing',
      '最近失败': 'Recent failures',
      '最近一次运行失败数': 'Failed runs in the latest cycle',
      '调度窗口': 'Schedule window',
      '{timezone} 每日': 'Daily · {timezone}',

      '业务实体定义': 'Business entity definitions',
      '暂无业务实体': 'No business entities',
      '实体定义来自 knowledge/entities/*.yml；实体草稿确认后写入对应类型文件。': 'Entity definitions come from knowledge/entities/*.yml; confirmed entity drafts are written to the matching type file.',
      '业务实体关系': 'Business entity relationships',
      '暂无业务实体关系': 'No business entity relationships',
      '关系记录来自 knowledge/entities/relationships.yml，格式为 source → type → target。': 'Relationship records come from knowledge/entities/relationships.yml as source → type → target.',
      '知识图谱整理日志': 'Knowledge graph logs',
      '暂无知识图谱整理日志': 'No knowledge graph logs',
      '每日 07:30 由知识整理 Agent 自动生成知识图谱整理日志。': 'Graph logs are generated daily at 07:30 by the Knowledge Curator Agent.',
      '别名': 'Aliases',
      '属性': 'Attributes',
      '其他': 'Other',
      '待确认实体草稿': 'Pending entity drafts',
      '待确认关系草稿': 'Pending relationship drafts',
      '未解析引用 {count}': 'Unresolved references {count}',
      '知识整理模块已停用：每日知识图谱整理与实体/关系草稿确认已关闭，仅可查看历史实体与关系。': 'Knowledge curation module is disabled: daily graph logging and entity/relationship draft confirmation are off; history remains viewable.',
      '{tenant} · {entities} 实体 · {relationships} 关系 · 草稿 {drafts}': '{tenant} · {entities} entities · {relationships} relations · {drafts} drafts',
      '{tenant} · 目录审计失败': '{tenant} · Catalog audit failed',
      '{tenant} · {themes} 主题 · {methods} 方法 · 未覆盖 {uncovered}': '{tenant} · {themes} themes · {methods} methods · {uncovered} uncovered',

      '分析主题与方法模块已停用：每日目录审计与主题/方法草稿确认已关闭，仅可查看历史目录。': 'Themes module is disabled: daily catalog audit and theme/method draft confirmation are off; history remains viewable.',
      '覆盖缺口': 'Coverage gaps',
      '暂无覆盖缺口': 'No coverage gaps',
      '规划中主题 {name} 尚未落地': 'Planned theme {name} is not implemented yet',
      '未被任何主题引用的方法：{methods}': 'Methods not referenced by any theme: {methods}',
      '主题 {theme} 引用了不存在的分析方法 {method}': 'Theme {theme} references missing method {method}',
      '主题与方法草稿': 'Theme & method drafts',
      '暂无主题与方法草稿': 'No theme or method drafts',
      '确认应用到目录': 'Apply to catalog',
      '最近目录快照': 'Latest catalog snapshot',
      '每日目录报告': 'Daily catalog reports',
      '暂无目录报告': 'No catalog reports',
      '主题 {count}': 'Themes {count}',
      '方法 {count}': 'Methods {count}',
      '未覆盖方法 {count}': 'Uncovered methods {count}',
      '基线方法': 'Baseline method',
      '阶段 {stage}': 'Stage {stage}',
      '通用方法链 {chain}': 'Baseline method chain {chain}',
      '未覆盖方法（不含基线） {count}': 'Uncovered methods (baseline excluded) {count}',
      '断链 {count}': 'Broken refs {count}',
      '已落地 {implemented} / 规划 {planned}': 'Implemented {implemented} / planned {planned}',
      '每日 08:15 由主题模块生成': 'Generated daily at 08:15 by the Themes module',
      '展开快照内容': 'Expand snapshot content',
      '确认应用到知识库': 'Apply to knowledge base',
    };

    const TABS = [
      { id: 'agents', key: 'Agent 模块', icon: 'grid' },
      { id: 'logs', key: '工作日志', icon: 'list' },
      { id: 'knowledge', key: '知识库', icon: 'book' },
      { id: 'themes', key: '分析主题', icon: 'layers' },
      { id: 'rsi', key: '需求与 RSI', icon: 'spark' },
      { id: 'governance', key: '治理看板', icon: 'shield' },
    ];

    const MODULE_IDS = ['data', 'analyst', 'governance', 'knowledge', 'review', 'themes', 'rsi'];

    const MODULE_META = {
      data: { short: '数据', hue: '#5b8def', icon: 'database' },
      analyst: { short: '分析', hue: '#9b7cf6', icon: 'chart' },
      governance: { short: '治理', hue: '#e8a33d', icon: 'shield' },
      knowledge: { short: '知识', hue: '#34c37a', icon: 'book' },
      review: { short: '复核', hue: '#38bdf8', icon: 'check' },
      themes: { short: '主题', hue: '#e879f9', icon: 'layers' },
      rsi: { short: '强化', hue: '#f97316', icon: 'spark' },
    };

    const TRIGGER_LABEL = {
      schedule: '每日调度',
      manual: '手动触发',
      'entry-tool': '统一入口',
      tool: '工具调用',
      'review-rerun': '复核补跑',
    };

    const STATUS_LABEL = {
      succeeded: '成功',
      failed: '失败',
      running: '运行中',
      skipped: '跳过',
      blocked: '已阻断',
    };

    function statusLabel(status, t) {
      return t(STATUS_LABEL[status] || status || '未知');
    }

    function triggerLabel(trigger, t) {
      return t(TRIGGER_LABEL[trigger] || trigger || '手动触发');
    }

    function pad2(value) {
      return String(value).padStart(2, '0');
    }

    function fmtTime(iso) {
      if (!iso) return '-';
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return String(iso);
      return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
    }

    function fmtClock(iso) {
      if (!iso) return '-';
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return String(iso);
      return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
    }

    function fmtDuration(run) {
      if (!run || !run.started_at || !run.finished_at) return '';
      const start = new Date(run.started_at).getTime();
      const end = new Date(run.finished_at).getTime();
      if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '';
      const seconds = (end - start) / 1000;
      return seconds < 1 ? '<1s' : `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
    }

    function moduleMeta(id) {
      return MODULE_META[id] || { short: '模块', hue: '#8b95a5', icon: 'grid' };
    }

    function moduleShort(id, t) {
      return t(moduleMeta(id).short);
    }

    function moduleLabel(module, t) {
      if (module && module.name) return t(module.name);
      return moduleShort(module && module.id, t);
    }

    function moduleDesc(module, t) {
      return module && module.description ? t(module.description) : '';
    }

    function tint(hue, amount) {
      return `color-mix(in srgb, ${hue} ${amount}%, transparent)`;
    }

    function agentResultChips(moduleId, summary, t) {
      if (!summary || typeof summary !== 'object') return [];
      if (moduleId === 'review') {
        const chips = [];
        if (summary.date) chips.push(t('复核日期 {date}', { date: summary.date }));
        chips.push(t(summary.verdict === 'pass' ? '结论：通过' : '结论：有异常'));
        if (Array.isArray(summary.retries)) chips.push(t('自动补跑 {count}', { count: summary.retries.length }));
        if (typeof summary.unresolved === 'number') chips.push(t('未解决 {count}', { count: summary.unresolved }));
        return chips;
      }
      if (moduleId === 'rsi') {
        const chips = [];
        if (summary.date) chips.push(t('总结日期 {date}', { date: summary.date }));
        if (typeof summary.requirements === 'number') chips.push(t('需求 {count}', { count: summary.requirements }));
        if (typeof summary.sessions === 'number') chips.push(t('会话 {count}', { count: summary.sessions }));
        if (typeof summary.proposals === 'number') chips.push(t('建议 {count}', { count: summary.proposals }));
        return chips;
      }
      const tenants = Array.isArray(summary.tenants) ? summary.tenants : [];
      return tenants.map(item => {
        const name = item.tenant || t('租户');
        if (moduleId === 'data') {
          if (!item.ok) return t('{tenant} · 管道失败', { tenant: name });
          return t('{tenant} · {state}', { tenant: name, state: t(item.skipped ? '幂等跳过' : '管道完成') });
        }
        if (moduleId === 'analyst') {
          if (!item.ok) return t('{tenant} · 分析失败', { tenant: name });
          return `${name} · ${item.anchor || '-'} ${item.label || ''}`.trim();
        }
        if (moduleId === 'governance') {
          if (!item.ok) return t('{tenant} · 看板失败', { tenant: name });
          return t('{tenant} · 质量门 {passed}/{total}', {
            tenant: name,
            passed: item.gates_passed ?? 0,
            total: (item.gates_passed ?? 0) + (item.gates_failed ?? 0),
          });
        }
        if (moduleId === 'knowledge') {
          if (!item.ok) return t('{tenant} · 整理失败', { tenant: name });
          return t('{tenant} · {entities} 实体 · {relationships} 关系 · 草稿 {drafts}', {
            tenant: name,
            entities: item.entities ?? 0,
            relationships: item.relationships ?? 0,
            drafts: item.pending_drafts ?? 0,
          });
        }
        if (moduleId === 'themes') {
          if (!item.ok) return t('{tenant} · 目录审计失败', { tenant: name });
          return t('{tenant} · {themes} 主题 · {methods} 方法 · 未覆盖 {uncovered}', {
            tenant: name,
            themes: item.themes ?? 0,
            methods: item.methods ?? 0,
            uncovered: item.uncovered_methods ?? 0,
          });
        }
        return t('{tenant} · {state}', { tenant: name, state: t(item.ok ? '完成' : '失败') });
      });
    }

    async function api(path, init) {
      const options = { method: 'GET', ...(init || {}) };
      const headers = { ...(options.headers || {}) };
      if (options.body !== undefined) headers['content-type'] = 'application/json';
      const res = await fetch(path, { ...options, headers });
      const text = await res.text();
      let data = null;
      if (text) {
        try { data = JSON.parse(text); } catch (error) { data = null; }
      }
      if (!res.ok) {
        const message = (data && data.error && data.error.message) || `HTTP ${res.status}`;
        throw new Error(message);
      }
      return data;
    }

    const CSS = `
.fa-root {
  --fa-bg: var(--dsw-alias-bg-base, #ffffff);
  --fa-surface: var(--dsw-alias-bg-layer-1, #ffffff);
  --fa-surface-2: color-mix(in srgb, var(--dsw-alias-label-primary, #111318) 5%, var(--fa-surface));
  --fa-border: var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  --fa-border-strong: var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.16));
  --fa-text: var(--dsw-alias-label-primary, #111318);
  --fa-text-2: var(--dsw-alias-label-secondary, #555b66);
  --fa-text-3: var(--dsw-alias-label-tertiary, #8a9099);
  --fa-accent: var(--dsw-alias-state-business-primary, #4176e6);
  --fa-accent-soft: var(--dsw-alias-state-business-tertiary, #e4edfd);
  --fa-ok: var(--dsw-alias-state-success-primary, #22c55e);
  --fa-ok-soft: var(--dsw-alias-state-success-tertiary, #e6faed);
  --fa-ok-text: color-mix(in srgb, var(--fa-ok) 62%, var(--fa-text));
  --fa-warn: var(--dsw-alias-state-warn-primary, #f59e0b);
  --fa-warn-soft: var(--dsw-alias-state-warn-tertiary, #fef5e7);
  --fa-warn-text: color-mix(in srgb, var(--fa-warn) 68%, var(--fa-text));
  --fa-err: var(--dsw-alias-state-error-primary, #ec1313);
  --fa-err-soft: color-mix(in srgb, var(--fa-err) 9%, transparent);
  --fa-err-text: color-mix(in srgb, var(--fa-err) 70%, var(--fa-text));
  --fa-hover: var(--dsw-alias-interactive-bg-hover, rgba(0, 0, 0, 0.05));
  --fa-shadow: var(--dsw-elevation-panel, 0 3px 8px rgba(0, 0, 0, 0.04));
  --fa-font: var(--dsw-font-family, system-ui, -apple-system, "Segoe UI", sans-serif);
  --fa-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  height: 100%;
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  background: var(--fa-bg);
  color: var(--fa-text);
  font-family: var(--fa-font);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.fa-root *, .fa-root *::before, .fa-root *::after { box-sizing: border-box; }
.fa-shell { max-width: 1120px; margin: 0 auto; padding: 28px clamp(20px, 4vw, 44px) 72px; }

/* Header */
.fa-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; flex-wrap: wrap; margin-bottom: 24px; }
.fa-brand { display: flex; align-items: center; gap: 14px; min-width: 0; }
.fa-mark { width: 42px; height: 42px; border-radius: 13px; display: grid; place-items: center; flex: none; color: #ffffff;
  background: linear-gradient(140deg, #4176e6 0%, #56a0fe 100%); box-shadow: 0 8px 20px -8px rgba(65, 118, 230, 0.65); }
.fa-title { font-size: 21px; font-weight: 650; letter-spacing: -0.01em; margin: 0; line-height: 1.25; }
.fa-sub { display: flex; flex-wrap: wrap; gap: 4px 10px; margin-top: 4px; font-size: 12px; color: var(--fa-text-3); align-items: center; }
.fa-sub-sep { width: 3px; height: 3px; border-radius: 999px; background: currentColor; opacity: 0.55; }
.fa-mono { font-family: var(--fa-mono); font-size: 11px; }
.fa-controls { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.fa-select-wrap { position: relative; display: inline-flex; align-items: center; }
.fa-select-wrap > svg { position: absolute; right: 9px; pointer-events: none; color: var(--fa-text-3); }
.fa-select { appearance: none; height: 34px; padding: 0 30px 0 12px; border-radius: 10px; border: 1px solid var(--fa-border);
  background: var(--fa-surface); color: var(--fa-text); font: inherit; font-size: 12.5px; cursor: pointer; }
.fa-select:focus-visible { outline: none; border-color: var(--fa-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--fa-accent) 18%, transparent); }
.fa-icon-btn { width: 34px; height: 34px; border-radius: 10px; border: 1px solid var(--fa-border); background: var(--fa-surface);
  color: var(--fa-text-2); display: grid; place-items: center; cursor: pointer; padding: 0; transition: background 0.15s, color 0.15s; }
.fa-icon-btn:hover { background: var(--fa-hover); color: var(--fa-text); }

/* Stat strip */
.fa-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin-bottom: 22px; }
.fa-stat { border: 1px solid var(--fa-border); border-radius: 14px; background: var(--fa-surface); padding: 13px 15px;
  box-shadow: var(--fa-shadow); display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.fa-stat-label { font-size: 11.5px; color: var(--fa-text-3); display: flex; align-items: center; gap: 6px; }
.fa-stat-value { font-size: 24px; font-weight: 650; letter-spacing: -0.02em; line-height: 1.25; font-variant-numeric: tabular-nums; }
.fa-stat-value small { font-size: 13px; font-weight: 500; color: var(--fa-text-3); margin-left: 2px; }
.fa-stat-hint { font-size: 11px; color: var(--fa-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* Tabs */
.fa-tabs { display: inline-flex; padding: 4px; gap: 2px; border-radius: 12px; background: var(--fa-surface-2);
  margin-bottom: 18px; max-width: 100%; overflow-x: auto; }
.fa-tab { border: 0; background: transparent; color: var(--fa-text-2); font: inherit; font-size: 12.5px; font-weight: 500;
  padding: 7px 13px; border-radius: 9px; cursor: pointer; display: inline-flex; align-items: center; gap: 7px;
  white-space: nowrap; transition: background 0.15s, color 0.15s; }
.fa-tab:hover { color: var(--fa-text); }
.fa-tab.active { background: var(--fa-surface); color: var(--fa-text); font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 1px var(--fa-border); }
.fa-tab-count { font-size: 10.5px; padding: 0 5px; min-width: 18px; height: 18px; border-radius: 999px;
  display: inline-grid; place-items: center; background: color-mix(in srgb, currentColor 12%, transparent);
  font-variant-numeric: tabular-nums; font-weight: 600; }

/* Banners */
.fa-banner { display: flex; align-items: flex-start; gap: 9px; padding: 11px 13px; border-radius: 12px; font-size: 12.5px;
  margin-bottom: 16px; border: 1px solid var(--fa-border); background: var(--fa-surface); color: var(--fa-text); }
.fa-banner > svg { flex: none; margin-top: 1px; }
.fa-banner.ok { border-color: color-mix(in srgb, var(--fa-ok) 35%, transparent); background: var(--fa-ok-soft); }
.fa-banner.ok > svg { color: var(--fa-ok-text); }
.fa-banner.warn { border-color: color-mix(in srgb, var(--fa-warn) 40%, transparent); background: var(--fa-warn-soft); }
.fa-banner.warn > svg { color: var(--fa-warn-text); }
.fa-banner.err { border-color: color-mix(in srgb, var(--fa-err) 35%, transparent); background: var(--fa-err-soft); }
.fa-banner.err > svg { color: var(--fa-err-text); }
.fa-banner-close { margin-left: auto; border: 0; background: transparent; color: var(--fa-text-3); cursor: pointer;
  padding: 2px; border-radius: 6px; display: grid; place-items: center; flex: none; }
.fa-banner-close:hover { background: var(--fa-hover); color: var(--fa-text); }

/* Agent cards */
.fa-agent-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 14px; }
.fa-agent { border: 1px solid var(--fa-border); border-radius: 16px; background: var(--fa-surface); padding: 17px 18px 15px;
  display: flex; flex-direction: column; gap: 13px; box-shadow: var(--fa-shadow); transition: border-color 0.15s, box-shadow 0.15s; min-width: 0; }
.fa-agent:hover { border-color: var(--fa-border-strong); }
.fa-agent.off { background: color-mix(in srgb, var(--fa-text) 2.5%, var(--fa-surface)); }
.fa-agent.off .fa-agent-body { opacity: 0.6; }
.fa-agent-head { display: flex; gap: 12px; align-items: flex-start; }
.fa-agent-icon { width: 38px; height: 38px; border-radius: 11px; display: grid; place-items: center; flex: none; }
.fa-agent-heading { min-width: 0; flex: 1; }
.fa-agent-name { font-size: 14.5px; font-weight: 600; line-height: 1.3; display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.fa-chip { font-size: 10.5px; font-family: var(--fa-mono); padding: 1px 6px; border-radius: 5px; color: var(--fa-text-2);
  background: color-mix(in srgb, var(--fa-text) 7%, transparent); font-weight: 500; }
.fa-agent-desc { font-size: 12px; color: var(--fa-text-2); line-height: 1.55; margin-top: 4px; }
.fa-agent-body { display: flex; flex-direction: column; gap: 11px; }
.fa-meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.fa-meta { padding: 8px 10px; border-radius: 10px; background: var(--fa-surface-2); border: 1px solid var(--fa-border); min-width: 0; }
.fa-meta-k { font-size: 10.5px; color: var(--fa-text-3); margin-bottom: 2px; }
.fa-meta-v { font-size: 12px; font-weight: 550; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.fa-agent-result { display: flex; flex-wrap: wrap; gap: 6px; }
.fa-result-chip { font-size: 11px; padding: 3px 8px; border-radius: 7px; background: var(--fa-surface-2);
  border: 1px solid var(--fa-border); color: var(--fa-text-2); font-variant-numeric: tabular-nums; }
.fa-agent-foot { display: flex; align-items: center; gap: 8px; padding-top: 12px; border-top: 1px dashed var(--fa-border); margin-top: auto; }
.fa-agent-foot .fa-spacer { flex: 1; }

/* Switch */
.fa-switch { position: relative; width: 38px; height: 22px; border-radius: 999px; border: 0; padding: 0; cursor: pointer;
  background: color-mix(in srgb, var(--fa-text) 18%, transparent); transition: background 0.18s; flex: none; }
.fa-switch.on { background: var(--fa-accent); }
.fa-switch:disabled { opacity: 0.5; cursor: default; }
.fa-switch-thumb { position: absolute; top: 2px; left: 2px; width: 18px; height: 18px; border-radius: 999px; background: #ffffff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); transition: transform 0.18s; }
.fa-switch.on .fa-switch-thumb { transform: translateX(16px); }
.fa-switch:focus-visible { outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--fa-accent) 25%, transparent); }

/* Buttons */
.fa-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 32px; padding: 0 12px;
  border-radius: 9px; border: 1px solid var(--fa-border); background: var(--fa-surface); color: var(--fa-text);
  font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap;
  transition: background 0.15s, border-color 0.15s, opacity 0.15s; }
.fa-btn:hover:not(:disabled) { background: var(--fa-hover); border-color: var(--fa-border-strong); }
.fa-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.fa-btn.primary { background: var(--fa-accent); border-color: var(--fa-accent); color: #ffffff; }
.fa-btn.primary:hover:not(:disabled) { background: var(--fa-accent); filter: brightness(1.06); border-color: var(--fa-accent); }
.fa-btn.ghost { border-color: transparent; background: transparent; color: var(--fa-text-2); }
.fa-btn.ghost:hover:not(:disabled) { background: var(--fa-hover); color: var(--fa-text); border-color: transparent; }
.fa-btn.danger { color: var(--fa-err-text); border-color: color-mix(in srgb, var(--fa-err) 30%, transparent); }
.fa-btn.danger:hover:not(:disabled) { background: var(--fa-err-soft); border-color: color-mix(in srgb, var(--fa-err) 40%, transparent); }
.fa-btn.sm { height: 28px; padding: 0 10px; font-size: 11.5px; border-radius: 8px; }

/* Badges */
.fa-badge { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; font-weight: 500; padding: 1px 8px;
  border-radius: 999px; white-space: nowrap; line-height: 1.55; }
.fa-badge.ok { color: var(--fa-ok-text); background: var(--fa-ok-soft); }
.fa-badge.warn { color: var(--fa-warn-text); background: var(--fa-warn-soft); }
.fa-badge.err { color: var(--fa-err-text); background: var(--fa-err-soft); }
.fa-badge.info { color: var(--fa-accent); background: var(--fa-accent-soft); }
.fa-badge.neutral { color: var(--fa-text-2); background: var(--fa-surface-2); }
.fa-dot { width: 6px; height: 6px; border-radius: 999px; display: inline-block; flex: none; background: currentColor; }
.fa-dot.pulse { animation: fa-pulse 1.4s ease-in-out infinite; }
@keyframes fa-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }

/* Logs */
.fa-filters { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 14px; }
.fa-filter { display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 11px; border-radius: 999px;
  border: 1px solid var(--fa-border); background: var(--fa-surface); color: var(--fa-text-2); font: inherit; font-size: 12px;
  cursor: pointer; transition: background 0.15s, color 0.15s, border-color 0.15s; }
.fa-filter:hover { color: var(--fa-text); border-color: var(--fa-border-strong); }
.fa-filter.active { background: color-mix(in srgb, var(--fa-accent) 12%, transparent);
  border-color: color-mix(in srgb, var(--fa-accent) 45%, transparent); color: var(--fa-accent); font-weight: 600; }
.fa-runs { border: 1px solid var(--fa-border); border-radius: 16px; background: var(--fa-surface); overflow: hidden; box-shadow: var(--fa-shadow); }
.fa-run { border-bottom: 1px solid var(--fa-border); }
.fa-run:last-child { border-bottom: 0; }
.fa-run-main { display: flex; align-items: center; gap: 12px; padding: 12px 16px; cursor: pointer; width: 100%;
  border: 0; background: transparent; color: inherit; font: inherit; text-align: left; }
.fa-run-main:hover { background: var(--fa-hover); }
.fa-run-icon { width: 30px; height: 30px; border-radius: 9px; display: grid; place-items: center; flex: none; }
.fa-run-info { flex: 1; min-width: 0; }
.fa-run-title { font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.fa-run-sub { font-size: 11px; color: var(--fa-text-3); margin-top: 2px; display: flex; gap: 4px 12px; flex-wrap: wrap;
  font-variant-numeric: tabular-nums; align-items: center; }
.fa-run-caret { color: var(--fa-text-3); transition: transform 0.15s; flex: none; }
.fa-run.open .fa-run-caret { transform: rotate(90deg); }
.fa-run-detail { padding: 0 16px 14px 58px; display: flex; flex-direction: column; gap: 8px; }
.fa-run-detail-label { font-size: 11px; color: var(--fa-text-3); margin-bottom: 4px; }
.fa-output-list { display: flex; flex-wrap: wrap; gap: 6px; }

/* Panels */
.fa-cols { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr); gap: 14px; align-items: start; margin-bottom: 14px; }
.fa-panel { border: 1px solid var(--fa-border); border-radius: 16px; background: var(--fa-surface); box-shadow: var(--fa-shadow);
  overflow: hidden; min-width: 0; margin-bottom: 14px; }
.fa-cols .fa-panel { margin-bottom: 0; }
.fa-panel-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 13px 16px;
  border-bottom: 1px solid var(--fa-border); }
.fa-panel-title { font-size: 13px; font-weight: 600; display: flex; align-items: center; gap: 8px; }
.fa-panel-title > svg { color: var(--fa-text-3); }
.fa-panel-count { font-size: 11px; color: var(--fa-text-3); font-variant-numeric: tabular-nums; }
.fa-panel-body { padding: 6px 8px; display: flex; flex-direction: column; gap: 2px; }
.fa-panel-body.pad { padding: 14px 16px; gap: 12px; }
.fa-file-row { display: flex; align-items: center; gap: 9px; padding: 8px 10px; border-radius: 9px; font-size: 12px; min-width: 0; }
.fa-file-row:hover { background: var(--fa-hover); }
.fa-file-row > svg { color: var(--fa-text-3); flex: none; }
.fa-file-path { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fa-file-dir { color: var(--fa-text-3); font-family: var(--fa-mono); font-size: 11px; }
.fa-file-name { font-family: var(--fa-mono); font-size: 11.5px; color: var(--fa-text); font-weight: 500; }
.fa-draft { padding: 12px; border: 1px solid var(--fa-border); border-radius: 12px; background: var(--fa-surface-2);
  display: flex; flex-direction: column; gap: 9px; margin: 6px 8px; }
.fa-draft-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.fa-draft-title { font-size: 12.5px; font-weight: 600; }
.fa-draft-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.fa-pre { font-family: var(--fa-mono); font-size: 11px; line-height: 1.55; white-space: pre-wrap; word-break: break-word;
  background: var(--dsw-alias-markdown-code-block, #f7f8fa); border: 1px solid var(--fa-border); border-radius: 10px;
  padding: 10px 12px; margin: 0; max-height: 240px; overflow: auto; color: var(--fa-text-2); }
.fa-pre.tall { max-height: 420px; }

/* Governance */
.fa-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin-bottom: 14px; }
.fa-kpi { border: 1px solid var(--fa-border); border-radius: 14px; background: var(--fa-surface); padding: 14px 16px;
  box-shadow: var(--fa-shadow); min-width: 0; }
.fa-kpi-head { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--fa-text-2); font-weight: 550; margin-bottom: 10px; }
.fa-kpi-head > svg { color: var(--fa-text-3); }
.fa-kpi-row { display: flex; align-items: baseline; gap: 6px; flex-wrap: wrap; }
.fa-kpi-num { font-size: 24px; font-weight: 650; font-variant-numeric: tabular-nums; line-height: 1.15; letter-spacing: -0.02em; }
.fa-kpi-unit { font-size: 11.5px; color: var(--fa-text-3); }
.fa-kpi-sub { margin-top: 6px; font-size: 11px; color: var(--fa-text-3); display: flex; flex-wrap: wrap; gap: 4px 10px; }
.fa-movement { display: flex; flex-wrap: wrap; gap: 16px 24px; align-items: center; justify-content: space-between; padding: 15px 16px; }
.fa-movement-main { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.fa-movement-title { font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.fa-movement-sub { font-size: 11.5px; color: var(--fa-text-3); margin-top: 3px; }
.fa-metrics { display: flex; flex-wrap: wrap; gap: 12px 20px; margin-top: 4px; }
.fa-metric { display: flex; flex-direction: column; gap: 1px; padding-left: 14px; border-left: 1px solid var(--fa-border); }
.fa-metric-k { font-size: 10.5px; color: var(--fa-text-3); }
.fa-metric-v { font-size: 13px; font-weight: 600; font-variant-numeric: tabular-nums; }
.fa-link { color: var(--fa-accent); text-decoration: none; font-size: 12px; font-weight: 500; display: inline-flex; align-items: center; gap: 4px; }
.fa-link:hover { text-decoration: underline; }
.fa-checks { display: flex; flex-wrap: wrap; gap: 8px; }
.fa-check { display: inline-flex; align-items: center; gap: 6px; padding: 5px 9px; border-radius: 8px;
  border: 1px solid var(--fa-border); background: var(--fa-surface-2); font-size: 11.5px; color: var(--fa-text-2); }
.fa-audit-row { display: grid; grid-template-columns: 132px 96px minmax(0, 1fr); gap: 10px; padding: 9px 16px;
  border-bottom: 1px solid var(--fa-border); font-size: 11.5px; align-items: center; }
.fa-audit-row:last-child { border-bottom: 0; }
.fa-audit-time { color: var(--fa-text-3); font-variant-numeric: tabular-nums; font-family: var(--fa-mono); font-size: 10.5px; }
.fa-audit-actor { color: var(--fa-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fa-audit-action { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.fa-audit-target { color: var(--fa-text-3); font-family: var(--fa-mono); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* Details / empty */
.fa-details > summary { cursor: pointer; color: var(--fa-text-3); font-size: 11.5px; list-style: none;
  display: inline-flex; align-items: center; gap: 5px; user-select: none; }
.fa-details > summary::-webkit-details-marker { display: none; }
.fa-details > summary:hover { color: var(--fa-text-2); }
.fa-details[open] > summary { margin-bottom: 8px; }
.fa-details .fa-caret { transition: transform 0.15s; }
.fa-details[open] .fa-caret { transform: rotate(90deg); }
.fa-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  padding: 32px 16px; color: var(--fa-text-3); font-size: 12.5px; text-align: center; }
.fa-empty > svg { opacity: 0.6; }
.fa-loading { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 40px 16px; color: var(--fa-text-3); font-size: 12.5px; }
.fa-spin { animation: fa-rotate 0.9s linear infinite; }
@keyframes fa-rotate { to { transform: rotate(360deg); } }

@media (max-width: 860px) {
  .fa-cols { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .fa-shell { padding: 20px 16px 56px; }
  .fa-agent-grid { grid-template-columns: 1fr; }
  .fa-audit-row { grid-template-columns: 1fr; gap: 2px; padding: 10px 14px; }
  .fa-run-detail { padding-left: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .fa-root *, .fa-root *::before, .fa-root *::after { animation: none !important; transition: none !important; }
}
`;

    const ICON_PATHS = {
      grid: [['rect', { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 3, y: 14, width: 7, height: 7, rx: 1.5 }], ['rect', { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }]],
      list: [['path', { d: 'M8 6h13' }], ['path', { d: 'M8 12h13' }], ['path', { d: 'M8 18h13' }], ['circle', { cx: 3.5, cy: 6, r: 1 }], ['circle', { cx: 3.5, cy: 12, r: 1 }], ['circle', { cx: 3.5, cy: 18, r: 1 }]],
      book: [['path', { d: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20' }], ['path', { d: 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z' }]],
      shield: [['path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }], ['path', { d: 'm9 12 2 2 4-4' }]],
      database: [['ellipse', { cx: 12, cy: 5, rx: 8, ry: 3 }], ['path', { d: 'M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5' }], ['path', { d: 'M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6' }]],
      chart: [['path', { d: 'M4 19V5' }], ['path', { d: 'M4 19h16' }], ['path', { d: 'M8 15v-4' }], ['path', { d: 'M12 15V8' }], ['path', { d: 'M16 15v-6' }]],
      check: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'm8.5 12.5 2.5 2.5 4.5-5' }]],
      play: [['path', { d: 'M6 4.5v15l13-7.5-13-7.5z' }]],
      refresh: [['path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }], ['path', { d: 'M21 3v6h-6' }]],
      chevron: [['path', { d: 'm9 6 6 6-6 6' }]],
      down: [['path', { d: 'm6 9 6 6 6-6' }]],
      file: [['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }], ['path', { d: 'M14 2v6h6' }]],
      spark: [['path', { d: 'M12 3v4' }], ['path', { d: 'M12 17v4' }], ['path', { d: 'M3 12h4' }], ['path', { d: 'M17 12h4' }], ['path', { d: 'm5.6 5.6 2.8 2.8' }], ['path', { d: 'm15.6 15.6 2.8 2.8' }], ['path', { d: 'm18.4 5.6-2.8 2.8' }], ['path', { d: 'm8.4 15.6-2.8 2.8' }]],
      alert: [['path', { d: 'M10.3 3.6 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0z' }], ['path', { d: 'M12 9v4' }], ['path', { d: 'M12 17h.01' }]],
      info: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 11v5' }], ['path', { d: 'M12 8h.01' }]],
      clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]],
      users: [['path', { d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2' }], ['circle', { cx: 9, cy: 7, r: 4 }], ['path', { d: 'M22 21v-2a4 4 0 0 0-3-3.87' }], ['path', { d: 'M16 3.13a4 4 0 0 1 0 7.75' }]],
      wallet: [['path', { d: 'M20 12V8H6a2 2 0 0 1 0-4h12v4' }], ['path', { d: 'M4 6v12a2 2 0 0 0 2 2h14v-4' }], ['path', { d: 'M18 12a2 2 0 0 0 0 4h4v-4z' }]],
      external: [['path', { d: 'M15 3h6v6' }], ['path', { d: 'M10 14 21 3' }], ['path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }]],
      message: [['path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }]],
      activity: [['path', { d: 'M22 12h-4l-3 9L9 3l-3 9H2' }]],
      layers: [['path', { d: 'm12 2 9 5-9 5-9-5 9-5z' }], ['path', { d: 'm3 12 9 5 9-5' }], ['path', { d: 'm3 17 9 5 9-5' }]],
      inbox: [['path', { d: 'M22 12h-6l-2 3h-4l-2-3H2' }], ['path', { d: 'M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.7 4H7.3a2 2 0 0 0-1.8 1.1z' }]],
      close: [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]],
    };

    function Icon({ name, size = 16, className, strokeWidth = 1.7 }) {
      const shapes = ICON_PATHS[name] || ICON_PATHS.grid;
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        className: className || undefined,
      }, shapes.map(([tag, attrs], index) => h(tag, { key: index, ...attrs })));
    }

    function PanelIcon({ size = 20 }) {
      const edge = size || 20;
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('rect', { x: 3, y: 4, width: 18, height: 16, rx: 3 }),
      h('path', { d: 'M3 9h18' }),
      h('path', { d: 'M8 14v3' }),
      h('path', { d: 'M12 12.5V17' }),
      h('path', { d: 'M16 14v3' }));
    }

    function Badge({ tone, dot, pulse, children }) {
      return h('span', { className: `fa-badge ${tone || 'neutral'}` },
        dot ? h('span', { className: `fa-dot ${pulse ? 'pulse' : ''}` }) : null,
        children);
    }

    function runTone(status) {
      if (status === 'succeeded') return 'ok';
      if (status === 'failed' || status === 'blocked') return 'err';
      if (status === 'running') return 'info';
      return 'neutral';
    }

    function ModuleTile({ id, size = 34, iconSize = 17 }) {
      const meta = moduleMeta(id);
      return h('span', {
        className: 'fa-agent-icon',
        style: { width: size, height: size, borderRadius: Math.round(size * 0.3), background: tint(meta.hue, 14), color: meta.hue },
      }, h(Icon, { name: meta.icon, size: iconSize }));
    }

    function Switch({ checked, disabled, onChange, label }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked,
        'aria-label': label,
        disabled,
        className: `fa-switch ${checked ? 'on' : ''}`,
        onClick: onChange,
      }, h('span', { className: 'fa-switch-thumb' }));
    }

    function JsonDetails({ label, value, open }) {
      if (value === undefined || value === null) return null;
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      return h('details', { className: 'fa-details', open: open || undefined },
        h('summary', null,
          h(Icon, { name: 'chevron', size: 12, className: 'fa-caret' }),
          label),
        h('pre', { className: 'fa-pre' }, text));
    }

    function EmptyState({ icon, title, hint }) {
      return h('div', { className: 'fa-empty' },
        h(Icon, { name: icon || 'inbox', size: 26 }),
        h('div', null, title),
        hint ? h('div', { style: { fontSize: '11.5px' } }, hint) : null);
    }

    function Loading({ text }) {
      return h('div', { className: 'fa-loading' },
        h(Icon, { name: 'refresh', size: 15, className: 'fa-spin' }),
        text || '加载中…');
    }

    function makeConsolePage(openSession, t, locale) {
      return function ConsolePage() {
        const [overview, setOverview] = useState(null);
        const [tab, setTab] = useState('agents');
        const [tenant, setTenant] = useState('');
        const [runs, setRuns] = useState([]);
        const [runFilter, setRunFilter] = useState('');
        const [expandedRun, setExpandedRun] = useState('');
        const [knowledge, setKnowledge] = useState(null);
        const [themes, setThemes] = useState(null);
        const [rsi, setRsi] = useState(null);
        const [governance, setGovernance] = useState(null);
        const [notice, setNotice] = useState(null);
        const [error, setError] = useState('');
        const [busy, setBusy] = useState('');
        const [tick, setTick] = useState(0);

        useEffect(() => {
          if (!locale || typeof locale.subscribe !== 'function') return undefined;
          return locale.subscribe(() => setTick(value => value + 1));
        }, []);

        const loadOverview = useCallback(async (wantedTenant) => {
          try {
            const query = wantedTenant ? `?tenant=${encodeURIComponent(wantedTenant)}` : '';
            const data = await api(`/finance-agent/api/overview${query}`);
            setOverview(data);
            setError('');
            setTenant(prev => wantedTenant || prev || data.default_tenant || (data.tenants && data.tenants[0]) || '');
          } catch (err) {
            setError(String(err.message || err));
          }
        }, []);

        useEffect(() => { loadOverview(); }, [loadOverview]);

        useEffect(() => {
          if (!overview) return;
          if (!tenant) {
            const fallback = overview.default_tenant || (overview.tenants && overview.tenants[0]) || '';
            if (fallback) setTenant(fallback);
          }
        }, [overview, tenant]);

        useEffect(() => {
          if (tab !== 'logs') return undefined;
          let cancelled = false;
          const params = new URLSearchParams({ limit: '100' });
          if (runFilter) params.set('module', runFilter);
          api(`/finance-agent/api/runs?${params.toString()}`)
            .then(data => { if (!cancelled) setRuns((data && data.runs) || []); })
            .catch(err => { if (!cancelled) setError(String(err.message || err)); });
          return () => { cancelled = true; };
        }, [tab, runFilter, tick]);

        useEffect(() => {
          if (tab !== 'knowledge' || !tenant) return undefined;
          let cancelled = false;
          api(`/finance-agent/api/knowledge?tenant=${encodeURIComponent(tenant)}`)
            .then(data => { if (!cancelled) setKnowledge(data); })
            .catch(err => { if (!cancelled) setError(String(err.message || err)); });
          return () => { cancelled = true; };
        }, [tab, tenant, tick]);

        useEffect(() => {
          if (tab !== 'themes' || !tenant) return undefined;
          let cancelled = false;
          api(`/finance-agent/api/themes?tenant=${encodeURIComponent(tenant)}`)
            .then(data => { if (!cancelled) setThemes(data); })
            .catch(err => { if (!cancelled) setError(String(err.message || err)); });
          return () => { cancelled = true; };
        }, [tab, tenant, tick]);

        useEffect(() => {
          if (tab !== 'rsi' || !tenant) return undefined;
          let cancelled = false;
          api(`/finance-agent/api/rsi?tenant=${encodeURIComponent(tenant)}`)
            .then(data => { if (!cancelled) setRsi(data); })
            .catch(err => { if (!cancelled) setError(String(err.message || err)); });
          return () => { cancelled = true; };
        }, [tab, tenant, tick]);

        useEffect(() => {
          if (tab !== 'governance' || !tenant) return undefined;
          let cancelled = false;
          api(`/finance-agent/api/governance?tenant=${encodeURIComponent(tenant)}`)
            .then(data => { if (!cancelled) setGovernance(data); })
            .catch(err => { if (!cancelled) setError(String(err.message || err)); });
          return () => { cancelled = true; };
        }, [tab, tenant, tick]);

        const refreshAll = useCallback(() => {
          loadOverview(tenant);
          setTick(value => value + 1);
        }, [loadOverview, tenant]);

        const toggleModule = async (module) => {
          setBusy(module.id);
          try {
            await api(`/finance-agent/api/modules/${encodeURIComponent(module.id)}/toggle`, {
              method: 'POST',
              body: JSON.stringify({ enabled: !module.enabled }),
            });
            setNotice({ tone: 'ok', text: t('{name} 已{state}', {
              name: moduleLabel(module, t),
              state: t(module.enabled ? '停用' : '启用'),
            }) });
            await loadOverview(tenant);
            setTick(value => value + 1);
          } catch (err) {
            setNotice({ tone: 'err', text: t('切换失败：{message}', { message: String(err.message || err) }) });
          } finally {
            setBusy('');
          }
        };

        const runModuleNow = async (module) => {
          setBusy(module.id);
          try {
            const result = await api(`/finance-agent/api/modules/${encodeURIComponent(module.id)}/run`, {
              method: 'POST',
              body: JSON.stringify({ tenant }),
            });
            if (result.ok) {
              setNotice({ tone: 'ok', text: t('{name} 已运行完成（{status}）', {
                name: moduleLabel(module, t),
                status: result.status || 'succeeded',
              }) });
            } else {
              const reason = result.reason || (result.error && result.error.message) || (result.error && result.error.code) || result.status || t('未完成');
              setNotice({ tone: 'warn', text: t('{name} 未运行：{reason}', { name: moduleLabel(module, t), reason }) });
            }
            await loadOverview(tenant);
            setTick(value => value + 1);
          } catch (err) {
            setNotice({ tone: 'err', text: t('运行失败：{message}', { message: String(err.message || err) }) });
          } finally {
            setBusy('');
          }
        };

        const decideDraft = async (draft, decision) => {
          setBusy(draft.draft_id);
          const isThemeDraft = draft.kind === 'analysis-theme' || draft.kind === 'analysis-method';
          const endpoint = isThemeDraft
            ? `/finance-agent/api/themes/drafts/${encodeURIComponent(draft.draft_id)}/confirm`
            : `/finance-agent/api/knowledge/drafts/${encodeURIComponent(draft.draft_id)}/confirm`;
          try {
            const result = await api(endpoint, {
              method: 'POST',
              body: JSON.stringify({ tenant, decision }),
            });
            if (result.ok) {
              setNotice({ tone: 'ok', text: decision === 'reject'
                ? t('草稿 {id} 已拒绝', { id: draft.draft_id })
                : t('草稿 {id} 已确认', { id: draft.draft_id }) });
            } else {
              setNotice({ tone: 'warn', text: t('草稿未应用：{reason}{conflicts}', {
                reason: result.reason,
                conflicts: result.conflicts ? ' ' + JSON.stringify(result.conflicts) : '',
              }) });
            }
            setTick(value => value + 1);
          } catch (err) {
            setNotice({ tone: 'err', text: t('操作失败：{message}', { message: String(err.message || err) }) });
          } finally {
            setBusy('');
          }
        };

        const stats = useMemo(() => {
          const modules = (overview && overview.modules) || [];
          const enabled = modules.filter(item => item.enabled).length;
          const running = modules.filter(item => item.running).length;
          const failed = modules.filter(item => item.last_run && item.last_run.status === 'failed').length;
          const times = modules
            .map(item => item.schedule && item.schedule.enabled ? item.schedule.time : null)
            .filter(Boolean)
            .sort();
          const windowText = times.length > 1 ? `${times[0]} – ${times[times.length - 1]}` : (times[0] || '-');
          return { total: modules.length, enabled, running, failed, windowText };
        }, [overview]);

        const tabCounts = useMemo(() => {
          const counts = {};
          if (overview && overview.modules) counts.agents = overview.modules.length;
          if (tab === 'logs' && runs) counts.logs = runs.length;
          if (knowledge) {
            const drafts = (knowledge.drafts || []).filter(item => item.state === 'pending' && (item.kind === 'entity' || item.kind === 'entity-relationship')).length;
            if (drafts > 0) counts.knowledge = drafts;
          }
          if (themes) {
            const drafts = (themes.drafts || []).filter(item => item.state === 'pending').length;
            if (drafts > 0) counts.themes = drafts;
          }
          if (rsi && rsi.summary && Array.isArray(rsi.summary.proposals) && rsi.summary.proposals.length > 0) {
            counts.rsi = rsi.summary.proposals.length;
          }
          return counts;
        }, [overview, runs, knowledge, rsi, tab]);

        const renderBanner = () => {
          if (!notice && !error) return null;
          const item = error ? { tone: 'err', text: t('错误：{message}', { message: error }) } : notice;
          const icon = item.tone === 'ok' ? 'check' : item.tone === 'warn' ? 'alert' : 'alert';
          return h('div', { className: `fa-banner ${item.tone || ''}` },
            h(Icon, { name: icon, size: 15 }),
            h('div', null, item.text),
            h('button', {
              type: 'button',
              className: 'fa-banner-close',
              'aria-label': t('关闭提示'),
              onClick: () => { setNotice(null); setError(''); },
            }, h(Icon, { name: 'close', size: 14 })));
        };

        const renderAgents = () => {
          if (!overview) return h(Loading, { text: t('加载中…') });
          const modules = overview.modules || [];
          return h('div', { className: 'fa-agent-grid' }, modules.map(module => {
            const meta = moduleMeta(module.id);
            const last = module.last_run;
            const chips = last ? agentResultChips(module.id, last.summary, t) : [];
            const busyHere = busy === module.id;
            return h('div', { className: `fa-agent ${module.enabled ? '' : 'off'}`, key: module.id },
              h('div', { className: 'fa-agent-head' },
                h(ModuleTile, { id: module.id, size: 38, iconSize: 18 }),
                h('div', { className: 'fa-agent-heading' },
                  h('div', { className: 'fa-agent-name' },
                    moduleLabel(module, t),
                    h('span', { className: 'fa-chip' }, module.preset || module.id)),
                  h('div', { className: 'fa-agent-desc' }, moduleDesc(module, t))),
                h(Switch, {
                  checked: Boolean(module.enabled),
                  disabled: busy !== '',
                  label: t('{name} 启用开关', { name: moduleLabel(module, t) }),
                  onChange: () => toggleModule(module),
                })),
              h('div', { className: 'fa-agent-body' },
                h('div', { className: 'fa-meta-grid' },
                  h('div', { className: 'fa-meta' },
                    h('div', { className: 'fa-meta-k' }, t('每日调度')),
                    h('div', { className: 'fa-meta-v' },
                      h(Icon, { name: 'clock', size: 13 }),
                      module.schedule && module.schedule.enabled ? module.schedule.time : t('未启用'))),
                  h('div', { className: 'fa-meta' },
                    h('div', { className: 'fa-meta-k' }, t('运行状态')),
                    h('div', { className: 'fa-meta-v' },
                      module.running
                        ? h(Badge, { tone: 'info', dot: true, pulse: true }, t('运行中'))
                        : h(Badge, { tone: 'neutral', dot: true }, t('空闲'))))),
                h('div', { className: 'fa-meta' },
                  h('div', { className: 'fa-meta-k' }, t('最近一次运行')),
                  h('div', { className: 'fa-meta-v' },
                    last
                      ? [
                          h('span', { key: 'time', title: last.started_at }, fmtTime(last.started_at)),
                          h(Badge, { key: 'status', tone: runTone(last.status), dot: true }, statusLabel(last.status, t)),
                        ]
                      : h('span', { style: { color: 'var(--fa-text-3)', fontWeight: 400 } }, t('暂无运行记录')))),
                chips.length > 0
                  ? h('div', { className: 'fa-agent-result' }, chips.map((text, index) => h('span', { className: 'fa-result-chip', key: index }, text)))
                  : null),
              h('div', { className: 'fa-agent-foot' },
                h('button', {
                  type: 'button',
                  className: 'fa-btn primary sm',
                  disabled: busy !== '' || !module.enabled || module.running,
                  onClick: () => runModuleNow(module),
                },
                h(Icon, { name: busyHere ? 'refresh' : 'play', size: 12, className: busyHere ? 'fa-spin' : undefined }),
                busyHere ? t('运行中…') : t('立即运行')),
                h('button', {
                  type: 'button',
                  className: 'fa-btn sm',
                  disabled: !module.enabled,
                  onClick: () => openSession(module.preset),
                }, h(Icon, { name: 'message', size: 12 }), t('打开会话')),
                h('span', { className: 'fa-spacer' }),
                h('span', {
                  className: 'fa-chip',
                  style: { color: meta.hue, background: tint(meta.hue, 12) },
                }, module.id)));
          }));
        };

        const renderLogs = () => {
          return h('div', null,
            h('div', { className: 'fa-filters' },
              h('button', {
                type: 'button',
                className: `fa-filter ${runFilter === '' ? 'active' : ''}`,
                onClick: () => setRunFilter(''),
              }, t('全部')),
              MODULE_IDS.map(id => h('button', {
                key: id,
                type: 'button',
                className: `fa-filter ${runFilter === id ? 'active' : ''}`,
                onClick: () => setRunFilter(id),
              },
              h('span', { className: 'fa-dot', style: { background: moduleMeta(id).hue } }),
              moduleShort(id, t)))),
            runs.length === 0
              ? h('div', { className: 'fa-panel' }, h(EmptyState, {
                icon: 'list',
                title: t('暂无运行记录'),
                hint: t('可在 Agent 模块页点击「立即运行」或等待每日调度。'),
              }))
              : h('div', { className: 'fa-runs' }, runs.map(run => {
                const meta = moduleMeta(run.module);
                const open = expandedRun === run.run_id;
                const duration = fmtDuration(run);
                return h('div', { className: `fa-run ${open ? 'open' : ''}`, key: run.run_id },
                  h('button', {
                    type: 'button',
                    className: 'fa-run-main',
                    'aria-expanded': open,
                    onClick: () => setExpandedRun(open ? '' : run.run_id),
                  },
                  h(ModuleTile, { id: run.module, size: 30, iconSize: 15 }),
                  h('div', { className: 'fa-run-info' },
                    h('div', { className: 'fa-run-title' },
                      h('span', { style: { color: meta.hue } }, moduleShort(run.module, t)),
                      h('span', null, triggerLabel(run.trigger, t)),
                      h(Badge, { tone: runTone(run.status), dot: true, pulse: run.status === 'running' }, statusLabel(run.status, t))),
                    h('div', { className: 'fa-run-sub' },
                      h('span', null, fmtTime(run.started_at)),
                      duration ? h('span', null, t('耗时 {duration}', { duration })) : null,
                      h('span', { className: 'fa-mono' }, run.run_id))),
                  h(Icon, { name: 'chevron', size: 15, className: 'fa-run-caret' })),
                  open
                    ? h('div', { className: 'fa-run-detail' },
                      run.error
                        ? h('div', null,
                          h('div', { className: 'fa-run-detail-label' }, t('错误')),
                          h('pre', { className: 'fa-pre' }, typeof run.error === 'string' ? run.error : JSON.stringify(run.error, null, 2)))
                        : null,
                      run.summary
                        ? h('div', null,
                          h('div', { className: 'fa-run-detail-label' }, t('执行摘要')),
                          h('pre', { className: 'fa-pre' }, JSON.stringify(run.summary, null, 2)))
                        : null,
                      run.outputs && run.outputs.length > 0
                        ? h('div', null,
                          h('div', { className: 'fa-run-detail-label' }, t('产出')),
                          h('div', { className: 'fa-output-list' }, run.outputs.map((item, index) => h('span', { className: 'fa-result-chip', key: index }, item))))
                        : null,
                      !run.error && !run.summary && !(run.outputs && run.outputs.length)
                        ? h('div', { className: 'fa-run-detail-label' }, t('本次运行没有附加详情。'))
                        : null)
                    : null);
              })));
        };

        const renderDraftCard = (draft, enabled, confirmLabel) => h('div', { className: 'fa-draft', key: draft.draft_id },
          h('div', { className: 'fa-draft-head' },
            h('span', { className: 'fa-draft-title' }, `${draft.kind}${draft.key ? ` · ${draft.key}` : ''}`),
            h(Badge, { tone: 'warn', dot: true }, t('未信任草稿')),
            h('span', { className: 'fa-chip' }, draft.draft_id)),
          h('div', { className: 'fa-run-sub', style: { marginTop: 0 } },
            h('span', null, t('来源：{source}', {
              source: draft.source && draft.source.kind ? `${draft.source.kind}${draft.source.ref ? ':' + draft.source.ref : ''}` : '-',
            })),
            draft.created_at ? h('span', null, fmtTime(draft.created_at)) : null),
          h('pre', { className: 'fa-pre' }, typeof draft.content === 'string' ? draft.content : JSON.stringify(draft.content, null, 2)),
          h('div', { className: 'fa-draft-actions' },
            h('button', {
              type: 'button',
              className: 'fa-btn primary sm',
              disabled: busy !== '' || !enabled,
              onClick: () => decideDraft(draft, 'confirm'),
            }, h(Icon, { name: 'check', size: 12 }), t(confirmLabel || '确认')),
            h('button', {
              type: 'button',
              className: 'fa-btn danger sm',
              disabled: busy !== '' || !enabled,
              onClick: () => decideDraft(draft, 'reject'),
            }, t('拒绝'))));

        const renderKnowledge = () => {
          if (!knowledge) return h(Loading, { text: t('加载中…') });
          const enabled = Boolean(knowledge.module_enabled);
          const entities = knowledge.entities || [];
          const relationships = knowledge.relationships || [];
          const unresolved = knowledge.unresolved_refs || [];
          const drafts = (knowledge.drafts || []).filter(draft => draft.state === 'pending');
          const entityDrafts = drafts.filter(draft => draft.kind === 'entity');
          const relationDrafts = drafts.filter(draft => draft.kind === 'entity-relationship');
          const logs = knowledge.graph_logs || [];
          const types = [];
          for (const entity of entities) {
            const type = entity.type || t('其他');
            if (!types.includes(type)) types.push(type);
          }
          const entityLabel = (id) => {
            const hit = entities.find(item => item.id === id);
            return hit ? `${hit.canonical || id}` : id;
          };
          return h('div', null,
            !enabled ? h('div', { className: 'fa-banner warn' },
              h(Icon, { name: 'alert', size: 15 }),
              h('div', null, t('知识整理模块已停用：每日知识图谱整理与实体/关系草稿确认已关闭，仅可查看历史实体与关系。'))) : null,
            h('div', { className: 'fa-cols' },
              h('div', { className: 'fa-panel' },
                h('div', { className: 'fa-panel-head' },
                  h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'users', size: 15 }), t('业务实体定义')),
                  h('span', { className: 'fa-panel-count' }, t('{count} 个', { count: entities.length }))),
                entities.length === 0
                  ? h(EmptyState, { icon: 'users', title: t('暂无业务实体'), hint: t('实体定义来自 knowledge/entities/*.yml；实体草稿确认后写入对应类型文件。') })
                  : h('div', { className: 'fa-panel-body pad' }, types.map(type => h('div', { key: type, style: { marginBottom: 10 } },
                    h('div', { className: 'fa-filters' }, h('span', { className: 'fa-chip' }, type)),
                    entities.filter(entity => (entity.type || t('其他')) === type).map(entity => h('div', {
                      className: 'fa-meta', key: entity.id, style: { display: 'flex', flexDirection: 'column', gap: 4 },
                    },
                    h('div', { className: 'fa-agent-name' },
                      h('span', null, entity.canonical || entity.id),
                      h('span', { className: 'fa-chip' }, entity.id)),
                    Array.isArray(entity.aliases) && entity.aliases.length > 0
                      ? h('div', { className: 'fa-run-sub', style: { marginTop: 0, alignItems: 'flex-start' } },
                        h('span', { style: { color: 'var(--fa-text-3)' } }, t('别名')),
                        h('span', null, entity.aliases.join(t('、'))))
                      : null,
                    entity.attrs && Object.keys(entity.attrs).length > 0
                      ? h('div', { className: 'fa-run-sub', style: { marginTop: 0, alignItems: 'flex-start' } },
                        h('span', { style: { color: 'var(--fa-text-3)' } }, t('属性')),
                        h('span', null, Object.entries(entity.attrs).map(([key, value]) => `${key}=${value}`).join(' · ')))
                      : null)))))),
              h('div', { className: 'fa-panel' },
                h('div', { className: 'fa-panel-head' },
                  h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'layers', size: 15 }), t('业务实体关系')),
                  h('span', { className: 'fa-panel-count' }, t('{count} 个', { count: relationships.length }))),
                relationships.length === 0
                  ? h(EmptyState, { icon: 'layers', title: t('暂无业务实体关系'), hint: t('关系记录来自 knowledge/entities/relationships.yml，格式为 source → type → target。') })
                  : h('div', { className: 'fa-panel-body pad' }, relationships.map(relation => h('div', {
                    className: 'fa-meta', key: relation.id, style: { display: 'flex', flexDirection: 'column', gap: 4 },
                  },
                  h('div', { className: 'fa-agent-name' },
                    h('span', null, `${entityLabel(relation.source)} → ${relation.type || '-'} → ${entityLabel(relation.target)}`),
                    h('span', { className: 'fa-chip' }, relation.id)),
                  relation.evidence ? h('div', { className: 'fa-agent-desc', style: { marginTop: 0 } }, relation.evidence) : null,
                  relation.attrs && Object.keys(relation.attrs).length > 0
                    ? h('div', { className: 'fa-run-sub', style: { marginTop: 0, alignItems: 'flex-start' } },
                      h('span', { style: { color: 'var(--fa-text-3)' } }, t('属性')),
                      h('span', null, Object.entries(relation.attrs).map(([key, value]) => `${key}=${value}`).join(' · ')))
                    : null)))),
            unresolved.length > 0
              ? h('div', { className: 'fa-banner warn' },
                h(Icon, { name: 'alert', size: 15 }),
                h('div', null, t('未解析引用 {count}', { count: unresolved.length })),
                h('details', { className: 'fa-details', style: { marginLeft: 'auto' } },
                  h('summary', null, t('查看')),
                  h('pre', { className: 'fa-pre' }, JSON.stringify(unresolved, null, 2))))
              : null,
            entityDrafts.length > 0 || relationDrafts.length > 0
              ? h('div', { className: 'fa-cols' },
                h('div', { className: 'fa-panel' },
                  h('div', { className: 'fa-panel-head' },
                    h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'inbox', size: 15 }), t('待确认实体草稿')),
                    h('span', { className: 'fa-panel-count' }, t('{count} 个', { count: entityDrafts.length }))),
                  entityDrafts.length === 0
                    ? h(EmptyState, { icon: 'inbox', title: t('暂无待确认草稿') })
                    : h('div', { style: { padding: '6px 0 10px' } }, entityDrafts.map(draft => renderDraftCard(draft, enabled, '确认应用到知识库')))),
                h('div', { className: 'fa-panel' },
                  h('div', { className: 'fa-panel-head' },
                    h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'inbox', size: 15 }), t('待确认关系草稿')),
                    h('span', { className: 'fa-panel-count' }, t('{count} 个', { count: relationDrafts.length }))),
                  relationDrafts.length === 0
                    ? h(EmptyState, { icon: 'inbox', title: t('暂无待确认草稿') })
                    : h('div', { style: { padding: '6px 0 10px' } }, relationDrafts.map(draft => renderDraftCard(draft, enabled, '确认应用到知识库')))))
              : null,
            h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'spark', size: 15 }), t('知识图谱整理日志')),
                h('span', { className: 'fa-panel-count' }, t('{count} 份', { count: logs.length }))),
              logs.length === 0
                ? h(EmptyState, { icon: 'spark', title: t('暂无知识图谱整理日志'), hint: t('每日 07:30 由知识整理 Agent 自动生成知识图谱整理日志。') })
                : h('div', { className: 'fa-panel-body pad' }, logs.map((item, index) => h('details', {
                  className: 'fa-details',
                  key: item.name,
                  open: index === 0 || undefined,
                },
                h('summary', null,
                  h(Icon, { name: 'chevron', size: 12, className: 'fa-caret' }),
                  h('span', { style: { fontWeight: 600, color: 'var(--fa-text)' } }, item.date || item.name),
                  h('span', { className: 'fa-chip', style: { marginLeft: 6 } }, item.name)),
                item.content ? h('pre', { className: 'fa-pre tall' }, item.content) : null))))));
        };

        const renderThemes = () => {
          if (!themes) return h(Loading, { text: t('加载中…') });
          const enabled = Boolean(themes.module_enabled);
          const themeList = themes.themes || [];
          const methodList = themes.methods || [];
          const coverage = themes.coverage || {};
          const drafts = (themes.drafts || []).filter(draft => draft.state === 'pending');
          const reports = themes.reports || [];
          const snapshot = themes.summary;
          const methodLabel = (id) => {
            const hit = methodList.find(item => item.id === id);
            return hit ? `${hit.code || ''} ${hit.name || id}`.trim() : id;
          };
          const themeLabel = (id) => {
            const hit = themeList.find(item => item.id === id);
            return hit ? `${hit.code || ''} ${hit.name || id}`.trim() : id;
          };
          const uncovered = coverage.uncovered_methods || [];
          const broken = coverage.broken_refs || [];
          const planned = themeList.filter(theme => theme.status !== 'implemented');
          return h('div', null,
            !enabled ? h('div', { className: 'fa-banner warn' },
              h(Icon, { name: 'alert', size: 15 }),
              h('div', null, t('分析主题与方法模块已停用：每日目录审计与主题/方法草稿确认已关闭，仅可查看历史目录。'))) : null,
            methodList.some(method => method.baseline || method.stage)
              ? h('div', { className: 'fa-banner' },
                h(Icon, { name: 'activity', size: 15 }),
                h('div', null, t('通用方法链 {chain}', {
                  chain: methodList
                    .filter(method => method.baseline || method.stage)
                    .slice()
                    .sort((a, b) => (a.stage ?? 0) - (b.stage ?? 0))
                    .map(method => `${method.stage ?? '-'}. ${method.name || method.id}`)
                    .join(' → '),
                })))
              : null,
            h('div', { className: 'fa-stats' },
              h('div', { className: 'fa-stat' },
                h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'layers', size: 12 }), t('主题 {count}', { count: themeList.length })),
                h('div', { className: 'fa-stat-value' }, String(themeList.length)),
                h('div', { className: 'fa-stat-hint' }, t('已落地 {implemented} / 规划 {planned}', { implemented: coverage.implemented_themes ?? 0, planned: coverage.planned_themes ?? 0 }))),
              h('div', { className: 'fa-stat' },
                h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'activity', size: 12 }), t('方法 {count}', { count: methodList.length })),
                h('div', { className: 'fa-stat-value' }, String(methodList.length)),
                h('div', { className: 'fa-stat-hint' }, t('未覆盖方法（不含基线） {count}', { count: uncovered.length }))),
              h('div', { className: 'fa-stat' },
                h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'alert', size: 12 }), t('断链 {count}', { count: broken.length })),
                h('div', { className: 'fa-stat-value', style: { color: broken.length > 0 ? 'var(--fa-err-text)' : undefined } }, String(broken.length)),
                h('div', { className: 'fa-stat-hint' }, t('覆盖缺口'))),
              h('div', { className: 'fa-stat' },
                h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'clock', size: 12 }), t('每日目录报告')),
                h('div', { className: 'fa-stat-value' }, String(reports.length)),
                h('div', { className: 'fa-stat-hint' }, t('每日 08:15 由主题模块生成')))),
            h('div', { className: 'fa-cols' },
              h('div', { className: 'fa-panel' },
                h('div', { className: 'fa-panel-head' },
                  h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'layers', size: 15 }), t('分析主题')),
                  h('span', { className: 'fa-panel-count' }, t('{count} 个', { count: themeList.length }))),
                themeList.length === 0
                  ? h(EmptyState, { icon: 'layers', title: t('暂无分析主题'), hint: t('在 knowledge/themes/analysis-themes.yml 登记业务分析场景。') })
                  : h('div', { className: 'fa-panel-body pad' }, themeList.map(theme => h('div', {
                    className: 'fa-meta', key: theme.id, style: { display: 'flex', flexDirection: 'column', gap: 5 },
                  },
                  h('div', { className: 'fa-agent-name' },
                    h('span', null, `${theme.code || ''} ${theme.name || theme.id}`.trim()),
                    h(Badge, { tone: theme.status === 'implemented' ? 'ok' : 'neutral', dot: true }, theme.status === 'implemented' ? t('已落地') : t('规划中'))),
                  theme.scenario ? h('div', { className: 'fa-agent-desc', style: { marginTop: 0 } }, theme.scenario) : null,
                  h('div', { className: 'fa-run-sub', style: { marginTop: 0, alignItems: 'flex-start' } },
                    h('span', { style: { color: 'var(--fa-text-3)' } }, t('方法')),
                    h('span', null, (theme.methods || []).length > 0 ? (theme.methods || []).map(methodLabel).join(t('、')) : '-')),
                  Array.isArray(theme.missing_methods) && theme.missing_methods.length > 0
                    ? h('div', { className: 'fa-run-sub', style: { marginTop: 0 } },
                      h(Badge, { tone: 'warn', dot: true }, t('缺失方法 {methods}', { methods: theme.missing_methods.join(t('、')) })))
                    : null)))),
              h('div', { className: 'fa-panel' },
                h('div', { className: 'fa-panel-head' },
                  h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'activity', size: 15 }), t('分析方法')),
                  h('span', { className: 'fa-panel-count' }, t('{count} 个', { count: methodList.length }))),
                methodList.length === 0
                  ? h(EmptyState, { icon: 'activity', title: t('暂无分析方法') })
                  : h('div', { className: 'fa-panel-body pad' }, methodList.map(method => h('div', {
                    className: 'fa-meta', key: method.id, style: { display: 'flex', flexDirection: 'column', gap: 5 },
                  },
                  h('div', { className: 'fa-agent-name' },
                    h('span', null, `${method.code || ''} ${method.name || method.id}`.trim()),
                    method.stage ? h('span', { className: 'fa-chip' }, t('阶段 {stage}', { stage: method.stage })) : null,
                    method.baseline ? h(Badge, { tone: 'info', dot: true }, t('基线方法')) : null,
                    h('span', { className: 'fa-chip' }, method.id)),
                  method.intent ? h('div', { className: 'fa-agent-desc', style: { marginTop: 0 } }, method.intent) : null,
                  Array.isArray(method.used_by) && method.used_by.length > 0
                    ? h('div', { className: 'fa-run-sub', style: { marginTop: 0 } },
                      h('span', { style: { color: 'var(--fa-text-3)' } }, t('被主题引用')),
                      h('span', null, method.used_by.map(themeLabel).join(t('、'))))
                    : h('div', { className: 'fa-run-sub', style: { marginTop: 0 } },
                      h(Badge, { tone: 'warn', dot: true }, t('未被任何主题引用'))))))),
            h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'alert', size: 15 }), t('覆盖缺口')),
                h('span', { className: 'fa-panel-count' }, t('{count} 条', { count: planned.length + uncovered.length + broken.length }))),
              (planned.length + uncovered.length + broken.length) === 0
                ? h(EmptyState, { icon: 'check', title: t('暂无覆盖缺口') })
                : h('div', { className: 'fa-panel-body pad' },
                  planned.map(theme => h('div', { className: 'fa-run-sub', key: theme.id },
                    h(Badge, { tone: 'neutral', dot: true }, t('规划中')),
                    t('规划中主题 {name} 尚未落地', { name: `${theme.code || ''} ${theme.name || theme.id}`.trim() }))),
                  uncovered.map(id => h('div', { className: 'fa-run-sub', key: id },
                    h(Badge, { tone: 'warn', dot: true }, t('未被任何主题引用')),
                    t('未被任何主题引用的方法：{methods}', { methods: methodLabel(id) }))),
                  broken.map((ref, index) => h('div', { className: 'fa-run-sub', key: `broken-${index}` },
                    h(Badge, { tone: 'err', dot: true }, t('目录断链')),
                    t('主题 {theme} 引用了不存在的分析方法 {method}', { theme: ref.theme, method: ref.method }))))),
            h('div', { className: 'fa-cols' },
              h('div', { className: 'fa-panel' },
                h('div', { className: 'fa-panel-head' },
                  h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'inbox', size: 15 }), t('主题与方法草稿')),
                  h('span', { className: 'fa-panel-count' }, t('{count} 个', { count: drafts.length }))),
                drafts.length === 0
                  ? h(EmptyState, { icon: 'inbox', title: t('暂无主题与方法草稿') })
                  : h('div', { style: { padding: '6px 0 10px' } }, drafts.map(draft => renderDraftCard(draft, enabled, '确认应用到目录')))),
              h('div', { className: 'fa-panel' },
                h('div', { className: 'fa-panel-head' },
                  h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'file', size: 15 }), t('每日目录报告')),
                  h('span', { className: 'fa-panel-count' }, t('{count} 份', { count: reports.length }))),
                reports.length === 0
                  ? h(EmptyState, { icon: 'file', title: t('暂无目录报告') })
                  : h('div', { className: 'fa-panel-body pad' }, reports.map((item, index) => h('details', {
                    className: 'fa-details',
                    key: item.name,
                    open: index === 0 || undefined,
                  },
                  h('summary', null,
                    h(Icon, { name: 'chevron', size: 12, className: 'fa-caret' }),
                    h('span', { style: { fontWeight: 600, color: 'var(--fa-text)' } }, item.date || item.name),
                    h('span', { className: 'fa-chip', style: { marginLeft: 6 } }, item.name)),
                  item.content ? h('pre', { className: 'fa-pre tall' }, item.content) : null))))),
            snapshot ? h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'database', size: 15 }), t('最近目录快照'))),
              h('div', { className: 'fa-panel-body pad' },
                h(JsonDetails, { label: t('展开快照内容'), value: snapshot }))) : null));
        };

        const renderRsi = () => {
          if (!rsi) return h(Loading, { text: t('加载中…') });
          const enabled = Boolean(rsi.module_enabled);
          const summary = rsi.summary || {};
          const totals = summary.totals || {};
          const agents = summary.agents || [];
          const requirements = rsi.requirements || [];
          const proposals = rsi.proposals || (summary.proposals || []);
          const reports = rsi.reports || [];
          const priorityTone = (priority) => (priority === 'high' ? 'err' : priority === 'medium' ? 'warn' : 'neutral');
          const kindLabel = (kind) => t({
            'theme-gap': '主题缺口',
            'repeated-request': '重复需求',
            'method-gap': '方法未用',
            'catalog-broken-ref': '目录断链',
            'agent-idle': '模块闲置',
            'tool-failures': '工具失败',
          }[kind] || kind);
          const usageCell = (counts) => {
            const entries = Object.entries(counts || {});
            if (entries.length === 0) return h('span', { style: { color: 'var(--fa-text-3)' } }, '-');
            return entries.map(([key, value], index) => h('span', {
              key,
              className: 'fa-chip',
              style: { marginRight: index < entries.length - 1 ? 4 : 0 },
            }, `${key}×${value}`));
          };
          const statCards = [
            {
              icon: 'message', label: t('用户需求'),
              value: String(totals.requirements ?? requirements.length),
              hint: rsi.requirements_date ? t('{date} 记录', { date: rsi.requirements_date }) : t('尚无记录'),
            },
            {
              icon: 'users', label: t('会话'),
              value: String(totals.sessions ?? 0),
              hint: t('活跃模块 {count}', { count: totals.agents_active ?? 0 }),
            },
            {
              icon: 'activity', label: t('工具调用'),
              value: String(totals.tool_calls ?? 0),
              hint: t('失败 {count}', { count: totals.tool_errors ?? 0 }),
            },
            {
              icon: 'spark', label: t('自我强化建议'),
              value: String(proposals.length),
              hint: summary.date ? t('{date} 总结', { date: summary.date }) : t('每日 08:30 自动生成'),
            },
          ];
          const requirementPanel = h('div', { className: 'fa-panel' },
            h('div', { className: 'fa-panel-head' },
              h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'message', size: 15 }), t('用户需求记录')),
              h('span', { className: 'fa-panel-count' }, t('{count} 条', { count: requirements.length }))),
            requirements.length === 0
              ? h(EmptyState, { icon: 'message', title: t('暂无用户需求记录'), hint: t('在任意会话中向 Agent 提问后，RSI 会自动记录需求原文（已脱敏）。') })
              : h('div', { className: 'fa-panel-body pad' }, requirements.map(item => h('div', {
                className: 'fa-draft', key: item.requirement_id, style: { margin: 0 },
              },
              h('div', { className: 'fa-draft-head' },
                h('span', { className: 'fa-draft-title' }, item.text || t('（空）')),
                h('span', { className: 'fa-chip' }, item.agent_preset || 'standard')),
              h('div', { className: 'fa-run-sub', style: { marginTop: 0 } },
                h('span', null, fmtTime(item.captured_at)),
                h('span', null, t('第 {turn} 轮', { turn: item.turn ?? '-' })),
                h('span', { className: 'fa-mono' }, item.session_id))))));
          const usagePanel = h('div', { className: 'fa-panel' },
            h('div', { className: 'fa-panel-head' },
              h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'activity', size: 15 }), t('各 Agent 功能使用')),
              h('span', { className: 'fa-panel-count' }, summary.date || '-')),
            agents.length === 0
              ? h(EmptyState, { icon: 'activity', title: t('暂无使用数据') })
              : h('div', { className: 'fa-panel-body pad' }, agents.map(agent => h('div', {
                className: 'fa-meta', key: agent.module, style: { display: 'flex', flexDirection: 'column', gap: 6 },
              },
              h('div', { className: 'fa-agent-name' },
                h('span', { style: { color: moduleMeta(agent.module).hue } }, agent.name || agent.module),
                h('span', { className: 'fa-chip' }, agent.preset || agent.module),
                agent.sessions === 0
                  ? h(Badge, { tone: 'neutral', dot: true }, t('未使用'))
                  : h(Badge, { tone: 'info', dot: true }, t('{count} 会话', { count: agent.sessions }))),
              h('div', { className: 'fa-run-sub', style: { marginTop: 0 } },
                h('span', null, t('需求 {count}', { count: agent.requirements ?? 0 })),
                h('span', null, t('工具 {count}', { count: agent.tool_calls ?? 0 })),
                h('span', null, t('失败 {count}', { count: agent.tool_errors ?? 0 }))),
              h('div', { className: 'fa-run-sub', style: { marginTop: 0, alignItems: 'flex-start' } },
                h('span', { style: { color: 'var(--fa-text-3)' } }, 'skills'),
                h('span', null, usageCell(agent.skills))),
              h('div', { className: 'fa-run-sub', style: { marginTop: 0, alignItems: 'flex-start' } },
                h('span', { style: { color: 'var(--fa-text-3)' } }, 'tools'),
                h('span', null, usageCell(agent.tools))),
              Object.keys(agent.dispatches || {}).length > 0
                ? h('div', { className: 'fa-run-sub', style: { marginTop: 0, alignItems: 'flex-start' } },
                  h('span', { style: { color: 'var(--fa-text-3)' } }, t('分派')),
                  h('span', null, usageCell(agent.dispatches)))
                : null))));
          const proposalPanel = h('div', { className: 'fa-panel' },
            h('div', { className: 'fa-panel-head' },
              h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'spark', size: 15 }), t('自我强化建议')),
              h('span', { className: 'fa-panel-count' }, t('{count} 条', { count: proposals.length }))),
            proposals.length === 0
              ? h(EmptyState, { icon: 'spark', title: t('暂无自我强化建议'), hint: t('每日 08:30 由 RSI Agent 汇总需求、会话与 Skill/工具使用后生成。') })
              : h('div', { className: 'fa-panel-body pad' }, proposals.map(proposal => h('div', {
                className: 'fa-draft', key: proposal.id, style: { margin: 0 },
              },
              h('div', { className: 'fa-draft-head' },
                h('span', { className: 'fa-draft-title' }, proposal.title),
                h(Badge, { tone: priorityTone(proposal.priority), dot: true }, proposal.priority || 'low'),
                h('span', { className: 'fa-chip' }, kindLabel(proposal.kind))),
              proposal.reason ? h('div', { className: 'fa-agent-desc', style: { marginTop: 0 } }, t('原因：{reason}', { reason: proposal.reason })) : null,
              proposal.suggested_action ? h('div', { className: 'fa-agent-desc', style: { marginTop: 0 } }, t('建议：{action}', { action: proposal.suggested_action })) : null,
              proposal.evidence ? h('details', { className: 'fa-details' },
                h('summary', null, h(Icon, { name: 'chevron', size: 12, className: 'fa-caret' }), t('证据')),
                h('pre', { className: 'fa-pre' }, JSON.stringify(proposal.evidence, null, 2))) : null))));
          const reportsPanel = reports.length > 0
            ? h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'file', size: 15 }), t('每日 RSI 报告')),
                h('span', { className: 'fa-panel-count' }, t('{count} 份', { count: reports.length }))),
              h('div', { className: 'fa-panel-body pad' }, reports.map((item, index) => h('details', {
                className: 'fa-details',
                key: item.name,
                open: index === 0 || undefined,
              },
              h('summary', null,
                h(Icon, { name: 'chevron', size: 12, className: 'fa-caret' }),
                h('span', { style: { fontWeight: 600, color: 'var(--fa-text)' } }, item.date || item.name),
                h('span', { className: 'fa-chip', style: { marginLeft: 6 } }, item.name)),
              h('pre', { className: 'fa-pre tall' }, item.content)))))
            : null;
          return h('div', null,
            !enabled ? h('div', { className: 'fa-banner warn' },
              h(Icon, { name: 'alert', size: 15 }),
              h('div', null, t('自我强化模块已停用：每日 RSI 总结与建议生成已关闭，仅可查看历史记录。'))) : null,
            h('div', { className: 'fa-stats' }, statCards.map(card => h('div', { className: 'fa-stat', key: card.label },
              h('div', { className: 'fa-stat-label' }, h(Icon, { name: card.icon, size: 12 }), card.label),
              h('div', { className: 'fa-stat-value' }, card.value),
              h('div', { className: 'fa-stat-hint' }, card.hint)))),
            h('div', { className: 'fa-cols' }, requirementPanel, usagePanel),
            proposalPanel,
            reportsPanel);
        };

        const renderGovernance = () => {
          if (!governance) return h(Loading, { text: t('加载中…') });
          const enabled = Boolean(governance.module_enabled);
          const snapshot = governance.snapshot || {};
          const gates = snapshot.gates || {};
          const movement = snapshot.movement;
          const feedback = snapshot.feedback || {};
          const tickets = snapshot.tickets || {};
          const knowledgeSummary = snapshot.knowledge || {};
          const cost = snapshot.cost || {};
          const review = governance.review;
          const audit = snapshot.audit || [];
          const blocking = gates.blocking_failed || [];
          return h('div', null,
            !enabled ? h('div', { className: 'fa-banner warn' },
              h(Icon, { name: 'alert', size: 15 }),
              h('div', null, t('治理模块已停用：每日治理审计与看板刷新已暂停，以下为最近一次快照。'))) : null,
            h('div', { className: 'fa-kpi-grid' },
              h('div', { className: 'fa-kpi' },
                h('div', { className: 'fa-kpi-head' }, h(Icon, { name: 'shield', size: 14 }), t('质量门')),
                h('div', { className: 'fa-kpi-row' },
                  h('span', { className: 'fa-kpi-num' }, String(gates.passed || 0)),
                  h('span', { className: 'fa-kpi-unit' }, t('/ {total} 通过', { total: gates.total || 0 }))),
                h('div', { className: 'fa-kpi-sub' },
                  h('span', null, t('失败 {count}', { count: gates.failed || 0 })),
                  h('span', null, t('阻断 {count}', { count: blocking.length })))),
              h('div', { className: 'fa-kpi' },
                h('div', { className: 'fa-kpi-head' }, h(Icon, { name: 'message', size: 14 }), t('反馈与工单')),
                h('div', { className: 'fa-kpi-row' },
                  h('span', { className: 'fa-kpi-num' }, String(feedback.total || 0)),
                  h('span', { className: 'fa-kpi-unit' }, t('条反馈'))),
                h('div', { className: 'fa-kpi-sub' },
                  h('span', null, t('工单 {count}', { count: tickets.total || 0 })),
                  h('span', null, t('待确认草稿 {count}', { count: knowledgeSummary.pending_drafts || 0 })))),
              h('div', { className: 'fa-kpi' },
                h('div', { className: 'fa-kpi-head' }, h(Icon, { name: 'book', size: 14 }), t('知识资产')),
                h('div', { className: 'fa-kpi-row' },
                  h('span', { className: 'fa-kpi-num' }, String(knowledgeSummary.files || 0)),
                  h('span', { className: 'fa-kpi-unit' }, t('个知识文件'))),
                h('div', { className: 'fa-kpi-sub' },
                  h('span', null, t('待确认草稿 {count}', { count: knowledgeSummary.pending_drafts || 0 })))),
              h('div', { className: 'fa-kpi' },
                h('div', { className: 'fa-kpi-head' }, h(Icon, { name: 'wallet', size: 14 }), t('成本可见性')),
                h('div', { className: 'fa-kpi-row' },
                  h('span', { className: 'fa-kpi-num' }, String(cost.total_priced_amount || 0)),
                  h('span', { className: 'fa-kpi-unit' }, t('已配价金额'))),
                h('div', { className: 'fa-kpi-sub' },
                  h('span', null, t('未配价事件 {count}', { count: cost.unpriced_events || 0 }))))),
            blocking.length > 0
              ? h('div', { className: 'fa-banner err' },
                h(Icon, { name: 'alert', size: 15 }),
                h('div', null, t('存在 {count} 项阻断失败的质量门，请先处理后再放行。', { count: blocking.length })),
                h('details', { className: 'fa-details', style: { marginLeft: 'auto' } },
                  h('summary', null, t('查看')),
                  h('pre', { className: 'fa-pre' }, JSON.stringify(blocking, null, 2))))
              : null,
            h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'chart', size: 15 }), t('最新移动分析'))),
              movement
                ? h('div', { className: 'fa-movement' },
                  h('div', { className: 'fa-movement-main' },
                    h(ModuleTile, { id: 'analyst', size: 38, iconSize: 18 }),
                    h('div', null,
                      h('div', { className: 'fa-movement-title' },
                        t('锚点 {anchor}', { anchor: movement.anchor || '-' }),
                        h('span', { className: 'fa-chip' }, t('基期 {base}', { base: movement.base || '-' })),
                        movement.overall ? h(Badge, { tone: 'info', dot: true }, movement.overall.label) : null,
                        movement.overall ? h(Badge, { tone: 'warn' }, movement.overall.verdict) : null),
                      movement.overall
                        ? h('div', { className: 'fa-metrics' },
                          h('div', { className: 'fa-metric' },
                            h('span', { className: 'fa-metric-k' }, t('收入')),
                            h('span', { className: 'fa-metric-v' }, Number(movement.overall.rev1 || 0).toLocaleString())),
                          h('div', { className: 'fa-metric' },
                            h('span', { className: 'fa-metric-k' }, t('毛利率')),
                            h('span', { className: 'fa-metric-v' }, `${(Number(movement.overall.gm1 || 0) * 100).toFixed(1)}%`)),
                          h('div', { className: 'fa-metric' },
                            h('span', { className: 'fa-metric-k' }, 'DQ'),
                            h('span', { className: 'fa-metric-v' }, String(movement.dq || 0))),
                          h('div', { className: 'fa-metric' },
                            h('span', { className: 'fa-metric-k' }, t('闭合失败')),
                            h('span', { className: 'fa-metric-v' }, String(movement.closure_failures || 0))))
                        : null)),
                  h('a', { className: 'fa-link', href: `/finance-agent/${tenant}/movement`, target: '_blank', rel: 'noreferrer' },
                    t('打开只读报告'), h(Icon, { name: 'external', size: 13 })))
                : h(EmptyState, { icon: 'chart', title: t('暂无移动分析结果'), hint: t('等待分析 Agent 每日 06:30 运行，或在模块页手动触发。') })),
            h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'check', size: 15 }), t('每日复核')),
                review
                  ? h(Badge, { tone: review.verdict === 'pass' ? 'ok' : 'err', dot: true }, review.verdict === 'pass' ? t('通过') : t('有异常'))
                  : null),
              review
                ? h('div', { className: 'fa-panel-body pad' },
                  h('div', { className: 'fa-run-sub', style: { marginTop: 0 } },
                    h('span', null, t('复核日期 {date}', { date: review.date || '-' })),
                    h('span', null, t('未解决 {count}', { count: review.unresolved || 0 })),
                    h('span', null, t('自动补跑 {count}', { count: (review.retries || []).length }))),
                  (review.checks || []).length > 0
                    ? h('div', { className: 'fa-checks' }, review.checks.map(check => h('span', { className: 'fa-check', key: check.module },
                      h('span', { className: 'fa-dot', style: { background: check.status === 'ok' ? 'var(--fa-ok)' : 'var(--fa-err)' } }),
                      `${moduleShort(check.module, t)} · ${t(check.status === 'ok' ? '正常' : '异常')}`)))
                    : null,
                  h(JsonDetails, { label: t('查看复核详情'), value: { checks: review.checks, findings: review.findings, retries: review.retries } }))
                : h(EmptyState, { icon: 'check', title: t('暂无复核记录'), hint: t('每日 08:00 由复核 Agent 自动执行。') })),
            h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'activity', size: 15 }), t('最近审计')),
                h('span', { className: 'fa-panel-count' }, t('{count} 条', { count: audit.length }))),
              audit.length === 0
                ? h(EmptyState, { icon: 'activity', title: t('暂无审计记录') })
                : h('div', null, audit.map((item, index) => h('div', { className: 'fa-audit-row', key: index },
                  h('span', { className: 'fa-audit-time' }, fmtTime(item.ts)),
                  h('span', { className: 'fa-audit-actor', title: item.actor || '' }, item.actor || '-'),
                  h('div', { className: 'fa-audit-action' },
                    h('span', null, item.action || '-'),
                    item.target ? h('span', { className: 'fa-audit-target', title: String(item.target) }, String(item.target)) : null,
                    item.result ? h(Badge, { tone: item.result === 'ok' || item.result === 'success' ? 'ok' : 'neutral' }, String(item.result)) : null))))),
            h('div', { className: 'fa-panel' },
              h('div', { className: 'fa-panel-head' },
                h('div', { className: 'fa-panel-title' }, h(Icon, { name: 'layers', size: 15 }), t('反馈与工单明细'))),
              h('div', { className: 'fa-panel-body pad' },
                h(JsonDetails, { label: t('最近反馈（{count}）', { count: (feedback.latest || []).length }), value: feedback.latest && feedback.latest.length ? feedback.latest.slice(0, 5) : null }),
                h(JsonDetails, { label: t('成本明细（{count}）', { count: (cost.items || []).length }), value: cost.items && cost.items.length ? cost.items : null }))));
        };

        const head = h('div', { className: 'fa-top' },
          h('div', { className: 'fa-brand' },
            h('div', { className: 'fa-mark' }, h(Icon, { name: 'chart', size: 21, strokeWidth: 1.9 })),
            h('div', null,
              h('h1', { className: 'fa-title' }, t('财务工作台')),
              h('div', { className: 'fa-sub' },
                overview ? [
                  h('span', { key: 'root', title: overview.tenant_root }, t('实例 {root}', { root: overview.tenant_root || '-' })),
                  h('span', { className: 'fa-sub-sep', key: 's1' }),
                  h('span', { key: 'tz' }, t('时区 {timezone}', { timezone: overview.timezone || '-' })),
                ] : t('加载中…')))),
          h('div', { className: 'fa-controls' },
            overview && overview.tenants && overview.tenants.length > 0
              ? h('span', { className: 'fa-select-wrap' },
                h('select', {
                  className: 'fa-select',
                  'aria-label': t('选择租户'),
                  value: tenant,
                  onChange: event => { setTenant(event.target.value); setTick(value => value + 1); },
                }, overview.tenants.map(item => h('option', { key: item, value: item }, item))),
                h(Icon, { name: 'down', size: 14 }))
              : null,
            h('button', {
              type: 'button',
              className: 'fa-icon-btn',
              title: t('刷新'),
              'aria-label': t('刷新'),
              onClick: refreshAll,
            }, h(Icon, { name: 'refresh', size: 15 }))));

        const statStrip = h('div', { className: 'fa-stats' },
          h('div', { className: 'fa-stat' },
            h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'grid', size: 12 }), t('启用模块')),
            h('div', { className: 'fa-stat-value' }, String(stats.enabled), h('small', null, `/ ${stats.total}`)),
            h('div', { className: 'fa-stat-hint' }, t('可独立开关的 Agent 模块'))),
          h('div', { className: 'fa-stat' },
            h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'activity', size: 12 }), t('运行中')),
            h('div', { className: 'fa-stat-value' }, String(stats.running)),
            h('div', { className: 'fa-stat-hint' }, t('当前正在执行的任务'))),
          h('div', { className: 'fa-stat' },
            h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'alert', size: 12 }), t('最近失败')),
            h('div', { className: 'fa-stat-value', style: { color: stats.failed > 0 ? 'var(--fa-err-text)' : undefined } }, String(stats.failed)),
            h('div', { className: 'fa-stat-hint' }, t('最近一次运行失败数'))),
          h('div', { className: 'fa-stat' },
            h('div', { className: 'fa-stat-label' }, h(Icon, { name: 'clock', size: 12 }), t('调度窗口')),
            h('div', { className: 'fa-stat-value', style: { fontSize: '18px' } }, stats.windowText),
            h('div', { className: 'fa-stat-hint' }, t('{timezone} 每日', { timezone: (overview && overview.timezone) || 'Asia/Shanghai' }))));

        const tabs = h('div', { className: 'fa-tabs', role: 'tablist' }, TABS.map(item => h('button', {
          key: item.id,
          type: 'button',
          role: 'tab',
          'aria-selected': tab === item.id,
          className: `fa-tab ${tab === item.id ? 'active' : ''}`,
          onClick: () => setTab(item.id),
        },
        h(Icon, { name: item.icon, size: 14 }),
        t(item.key),
        tabCounts[item.id] !== undefined ? h('span', { className: 'fa-tab-count' }, String(tabCounts[item.id])) : null)));

        return h('div', { className: 'fa-root' },
          h('style', null, CSS),
          h('div', { className: 'fa-shell' },
            head,
            statStrip,
            renderBanner(),
            tabs,
            tab === 'agents' ? renderAgents() : null,
            tab === 'logs' ? renderLogs() : null,
            tab === 'knowledge' ? renderKnowledge() : null,
            tab === 'themes' ? renderThemes() : null,
            tab === 'rsi' ? renderRsi() : null,
            tab === 'governance' ? renderGovernance() : null));
      };
    }

    const ZH = Object.fromEntries(Object.keys(EN).map(key => [key, key]));
    const fallbackT = (key, params) => {
      if (!params) return key;
      return String(key).replace(/\{(\w+)\}/g, (match, name) => (name in params ? String(params[name]) : match));
    };

    return {
      inject: ['slots', 'uiWorkspace'],
      apply(ctx) {
        let t = fallbackT;
        const locale = typeof ctx.get === 'function' ? ctx.get('locale') : undefined;
        if (locale && typeof locale.register === 'function' && typeof locale.bind === 'function') {
          ctx.effect(() => locale.register(NS, { zh: ZH, en: EN }), 'finance-agent-console: dictionaries');
          t = locale.bind(NS);
        }
        const openSession = (preset) => {
          const workspace = ctx.get('uiWorkspace');
          if (workspace && typeof workspace.startSession === 'function') {
            workspace.startSession(undefined, { agentPreset: preset });
          }
        };
        const ConsolePage = makeConsolePage(openSession, t, locale);
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 30,
          label: () => t('财务工作台'),
        }, PanelIcon));
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, ConsolePage));
      },
    };
  },
});
