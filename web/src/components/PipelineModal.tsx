import React, { useEffect } from 'react';

interface PipelineModalProps {
  open: boolean;
  onClose: () => void;
}

const PIPELINE_STAGES: Array<{
  num: string;
  title: string;
  role: string;
  roleType: 'human' | 'collab';
  desc: string;
}> = [
  {
    num: '01',
    title: '选题',
    role: '人定命题 · AI 逼问',
    roleType: 'collab',
    desc: '只填标题与动机；一键生成含单一论点、反方质疑与追问的完整选题反馈。',
  },
  {
    num: '02',
    title: '初稿',
    role: '人类独占',
    roleType: 'human',
    desc: '手写或语音口述完成初稿，受防覆写保护，不让 AI 代写。',
  },
  {
    num: '03',
    title: '审核',
    role: '先打批注 · 再重组',
    roleType: 'collab',
    desc: 'AI 先按 5 条红线挑刺打批注，你裁决后再反平滑分叉改稿。',
  },
  {
    num: '04',
    title: '定稿',
    role: '人类最终塑形',
    roleType: 'human',
    desc: '亲手打磨终稿温度与节奏，发稿前做朗读与人味自检。',
  },
  {
    num: '05',
    title: '衍生',
    role: 'AI 机械适配',
    roleType: 'collab',
    desc: '基于定稿改写英文版、摘要或 Newsletter，保留一手案例。',
  },
  {
    num: '06',
    title: '发布',
    role: 'AI 多端输出',
    roleType: 'collab',
    desc: '适配 X / 公众号 / 小红书或 Markdown 直出，拒绝模板腔。',
  },
];

export const PipelineModal: React.FC<PipelineModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card pipeline-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pipeline-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="pipeline-modal-heading">
            <h3 id="pipeline-modal-title" className="modal-title">
              写作流水线
            </h3>
            <span className="pipeline-tagline">人定观点与终稿 · AI 诊断重组与分发</span>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="pipeline-modal-chain">
          01 选题 → 02 初稿 → 03 审核 → 04 定稿 → 05 衍生 → 06 发布
        </div>

        <div className="pipeline-flow">
          {PIPELINE_STAGES.map((item) => (
            <div key={item.num} className="pipeline-node">
              <div className="pipeline-node-head">
                <span className="pipeline-num">{item.num}</span>
                <span className="pipeline-node-title">{item.title}</span>
              </div>
              <span className={`pipeline-role ${item.roleType}`}>{item.role}</span>
              <div className="pipeline-node-desc">{item.desc}</div>
            </div>
          ))}
        </div>

        <div className="pipeline-principle">
          核心原则：人类守住观点、真实经历与终稿质感；Agent 负责前期逼问调研、中期对抗式挑刺与反平滑重组、后期多平台适配。
        </div>
      </div>
    </div>
  );
};
