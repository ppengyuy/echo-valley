import { useState, useSyncExternalStore } from 'react';
import { COPY } from '../copy';
import {
  FREE_MODELS,
  DEFAULT_MODEL,
  DEFAULT_OPENAI_BASE,
  DEFAULT_OPENAI_MODEL,
  SILICONFLOW_SIGNUP,
  SILICONFLOW_KEY_PAGE,
  SILICONFLOW_PRICING,
  clearRuntimeConfig,
  hasRuntimeKey,
  getRuntimeModel,
  getRuntimeChannel,
  getRuntimeBase,
  setRuntimeConfig,
  snapshot,
  subscribe,
  testRuntimeModel,
  type RuntimeChannel,
} from '../agent/runtimeModel';
import { Modal } from './Modal';
import JellyRadio from '../motion/JellyRadio.jsx';

interface ModelSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

/**
 * 运行时模型设置弹窗。
 *
 * 两条通道：硅基流动免费模型 / 自定义 OpenAI 兼容接口。
 * 密钥只从用户手里经内存送到用户选择的接口：
 * 不写 storage、不进 URL、不上传本项目服务器、不进构建包。
 */
export function ModelSettingsModal({ open, onClose }: ModelSettingsModalProps) {
  useSyncExternalStore(subscribe, snapshot, () => 'off');

  // 表单始终以「通道」为轴：切换时不丢已填的内容。
  const [channel, setChannel] = useState<RuntimeChannel>(() => getRuntimeChannel());
  const [key, setKey] = useState('');
  const [model, setModel] = useState(() => getRuntimeModel());
  const [custom, setCustom] = useState('');
  const [base, setBase] = useState(() => getRuntimeBase() || DEFAULT_OPENAI_BASE);
  const [openModel, setOpenModel] = useState(DEFAULT_OPENAI_MODEL);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);

  const connected = hasRuntimeKey();
  const activeChannel = channel;
  const siliconModel = custom.trim() || model || DEFAULT_MODEL;
  const activeModel = activeChannel === 'openai' ? openModel.trim() : siliconModel;

  const resetMessage = () => {
    setSaved(false);
    setMessage('');
  };

  const switchChannel = (next: RuntimeChannel) => {
    if (next === channel) return;
    setChannel(next);
    setKey('');
    resetMessage();
  };

  const chooseModel = (id: string) => {
    setModel(id);
    setCustom('');
    resetMessage();
  };

  const handleUse = async () => {
    if (testing) return;
    const value = key.trim();
    if (!value) {
      setMessage(COPY.modelNoKey);
      return;
    }
    if (!activeModel) {
      setMessage(activeChannel === 'openai' ? COPY.modelNoModel : COPY.modelNoModel);
      return;
    }

    setTesting(true);
    setMessage('');
    const result = await testRuntimeModel({
      channel: activeChannel,
      key: value,
      model: activeModel,
      base: activeChannel === 'openai' ? base : undefined,
    });
    setTesting(false);

    if (!result.text) {
      setMessage(COPY.modelTestFail.replace('{reason}', result.error ?? '连接失败'));
      return;
    }

    setRuntimeConfig(value, activeModel, activeChannel, activeChannel === 'openai' ? base : '');
    setKey('');
    setSaved(true);
    setMessage(COPY.modelSaved);
  };

  const handleClear = () => {
    clearRuntimeConfig();
    setKey('');
    setCustom('');
    setModel(DEFAULT_MODEL);
    setOpenModel(DEFAULT_OPENAI_MODEL);
    setBase(DEFAULT_OPENAI_BASE);
    setSaved(false);
    setMessage('');
  };

  const currentLabel =
    getRuntimeChannel() === 'openai'
      ? COPY.modelChannelOpenShort
      : COPY.modelChannelSiliconShort;

  return (
    <Modal
      open={open}
      title={COPY.modelTitle}
      onClose={onClose}
      label="model-settings"
      footer={<p className="modal-foot-note">{COPY.sessionNote}</p>}
    >
      <p className="model-intro">{COPY.modelIntro}</p>

      <div className="model-status" aria-live="polite">
        <span className={`model-status-dot ${connected ? 'is-on' : ''}`} aria-hidden="true" />
        <span>
          {connected
            ? COPY.modelCurrentChannel
                .replace('{channel}', currentLabel)
                .replace('{model}', getRuntimeModel())
            : '当前：山谷里备好的话'}
        </span>
      </div>

      <div className="model-field">
        <span>{COPY.modelChannelTitle}</span>
        <JellyRadio
          items={[
            { value: 'siliconflow', label: COPY.modelChannelSilicon },
            { value: 'openai', label: COPY.modelChannelOpen },
          ]}
          value={channel}
          onChange={(next: any) => switchChannel(next as RuntimeChannel)}
          size="md"
          ariaLabel={COPY.modelChannelTitle}
          swell={0.1}
          gap={8}
        />
      </div>

      {activeChannel === 'siliconflow' ? (
        <>
          <div className="model-steps">
            <h3>{COPY.modelStepTitle}</h3>
            <ol>
              <li>{COPY.modelStep1}</li>
              <li>{COPY.modelStep2}</li>
              <li>{COPY.modelStep3}</li>
            </ol>
            <div className="model-links">
              <a href={SILICONFLOW_SIGNUP} target="_blank" rel="noreferrer noopener">
                {COPY.modelSignup}
              </a>
              <a href={SILICONFLOW_KEY_PAGE} target="_blank" rel="noreferrer noopener">
                {COPY.modelKeyPage}
              </a>
              <a href={SILICONFLOW_PRICING} target="_blank" rel="noreferrer noopener">
                {COPY.modelPricing}
              </a>
            </div>
          </div>

          <label className="model-field">
            <span>{COPY.modelKeyLabel}</span>
            <input
              type="password"
              value={key}
              autoComplete="off"
              spellCheck={false}
              placeholder={COPY.modelKeyPlaceholder}
              onChange={(event) => {
                setKey(event.target.value);
                resetMessage();
              }}
            />
          </label>

          <div className="model-field">
            <span>{COPY.modelChooseLabel}</span>
            <div className="model-options">
              <JellyRadio
                items={FREE_MODELS.map((item) => ({ value: item.id, label: item.label }))}
                value={custom ? '' : model}
                onChange={(next: any) => chooseModel(next)}
                size="md"
                ariaLabel={COPY.modelChooseLabel}
                swell={0.1}
                gap={8}
              />
              <p className="model-option-note">
                {FREE_MODELS.find((item) => item.id === model)?.note ?? ''}
              </p>
            </div>
            <label className="model-custom">
              <span>{COPY.modelCustomLabel}</span>
              <input
                type="text"
                value={custom}
                autoComplete="off"
                spellCheck={false}
                placeholder={COPY.modelCustomPlaceholder}
                onChange={(event) => {
                  setCustom(event.target.value);
                  resetMessage();
                }}
              />
            </label>
            <p className="model-free-note">{COPY.modelFreeNote}</p>
          </div>
        </>
      ) : (
        <>
          <div className="model-steps">
            <p className="model-steps-lead">{COPY.modelOpenIntro}</p>
          </div>

          <label className="model-field">
            <span>{COPY.modelOpenBaseLabel}</span>
            <input
              type="text"
              value={base}
              autoComplete="off"
              spellCheck={false}
              placeholder={COPY.modelOpenBasePlaceholder}
              onChange={(event) => {
                setBase(event.target.value);
                resetMessage();
              }}
            />
            <small className="model-field-hint">{COPY.modelOpenBaseHint}</small>
          </label>

          <label className="model-field">
            <span>{COPY.modelOpenKeyLabel}</span>
            <input
              type="password"
              value={key}
              autoComplete="off"
              spellCheck={false}
              placeholder={COPY.modelOpenKeyPlaceholder}
              onChange={(event) => {
                setKey(event.target.value);
                resetMessage();
              }}
            />
          </label>

          <label className="model-field">
            <span>{COPY.modelOpenModelLabel}</span>
            <input
              type="text"
              value={openModel}
              autoComplete="off"
              spellCheck={false}
              placeholder={COPY.modelOpenModelPlaceholder}
              onChange={(event) => {
                setOpenModel(event.target.value);
                resetMessage();
              }}
            />
            <small className="model-field-hint">{COPY.modelOpenModelHint}</small>
          </label>

          <p className="model-free-note">{COPY.modelOpenNote}</p>
        </>
      )}

      <div className="model-actions">
        <button type="button" className="button primary" onClick={() => void handleUse()} disabled={testing}>
          {testing ? COPY.modelTesting : COPY.modelUse}
        </button>
        {connected ? (
          <button type="button" className="button ghost" onClick={handleClear}>
            {COPY.modelClear}
          </button>
        ) : null}
      </div>

      {message ? (
        <p className={`model-message ${saved ? 'is-ok' : ''}`} role="status">
          {message}
        </p>
      ) : null}

      <div className="model-safety">
        <h3>{COPY.modelSafetyTitle}</h3>
        <p>{COPY.modelSafety}</p>
        <ul>
          {COPY.modelSafetyList.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
