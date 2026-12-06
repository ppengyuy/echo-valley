import { useState, useSyncExternalStore } from 'react';
import { COPY } from '../copy';
import {
  PRESET_MODELS,
  DEFAULT_MODEL,
  DEFAULT_BASE,
  clearRuntimeConfig,
  hasRuntimeKey,
  getRuntimeModel,
  getRuntimeBase,
  baseForModel,
  setRuntimeConfig,
  snapshot,
  subscribe,
  testRuntimeModel,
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
 * 只接 OpenAI 兼容接口：预设几个常用模型，默认地址已配好，用户只需填 Key。
 * 高级项可改接口地址与自定义模型 ID，给「用别家兼容服务」留余地。
 * 密钥只从用户手里经内存送到接口：
 * 不写 storage、不进 URL、不上传本项目服务器、不进构建包。
 */
export function ModelSettingsModal({ open, onClose }: ModelSettingsModalProps) {
  useSyncExternalStore(subscribe, snapshot, () => 'off');

  const [key, setKey] = useState('');
  const [model, setModel] = useState(() => getRuntimeModel());
  const [customModel, setCustomModel] = useState('');
  const [base, setBase] = useState(() => getRuntimeBase() || DEFAULT_BASE);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState('');
  const [saved, setSaved] = useState(false);

  const connected = hasRuntimeKey();
  const activeModel = customModel.trim() || model;
  const activeNote = customModel.trim()
    ? COPY.modelCustomInUse
    : PRESET_MODELS.find((item) => item.id === model)?.note ?? '';

  const resetMessage = () => {
    setSaved(false);
    setMessage('');
  };

  const chooseModel = (id: string) => {
    setModel(id);
    setCustomModel('');
    // 点选模型即切到该服务的官方地址，用户不用自己填 Base URL。
    setBase(baseForModel(id));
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
      setMessage(COPY.modelNoModel);
      return;
    }

    setTesting(true);
    setMessage('');
    const result = await testRuntimeModel({
      key: value,
      model: activeModel,
      base,
    });
    setTesting(false);

    if (!result.text) {
      setMessage(COPY.modelTestFail.replace('{reason}', result.error ?? '连接失败'));
      return;
    }

    setRuntimeConfig(value, activeModel, base);
    setKey('');
    setSaved(true);
    setMessage(COPY.modelSaved);
  };

  const handleClear = () => {
    clearRuntimeConfig();
    setKey('');
    setCustomModel('');
    setModel(DEFAULT_MODEL);
    setBase(DEFAULT_BASE);
    setShowAdvanced(false);
    setSaved(false);
    setMessage('');
  };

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
            ? COPY.modelCurrentChannel.replace('{model}', getRuntimeModel())
            : '当前：山谷里备好的话'}
        </span>
      </div>

      <div className="model-field">
        <span>{COPY.modelChooseLabel}</span>
        <div className="model-options">
          <JellyRadio
            items={PRESET_MODELS.map((item) => ({ value: item.id, label: item.label }))}
            value={customModel ? '' : model}
            onChange={(next: any) => chooseModel(next)}
            size="md"
            ariaLabel={COPY.modelChooseLabel}
            swell={0.1}
            gap={8}
          />
          <p className="model-option-note">{activeNote}</p>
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

      <div className="model-advanced">
        <button
          type="button"
          className="text-button"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((value) => !value)}
        >
          {showAdvanced ? COPY.modelAdvancedHide : COPY.modelAdvancedShow}
        </button>
        {showAdvanced ? (
          <div className="model-advanced-body">
            <label className="model-field">
              <span>{COPY.modelBaseLabel}</span>
              <input
                type="text"
                value={base}
                autoComplete="off"
                spellCheck={false}
                placeholder={COPY.modelBasePlaceholder}
                onChange={(event) => {
                  setBase(event.target.value);
                  resetMessage();
                }}
              />
              <small className="model-field-hint">{COPY.modelBaseHint}</small>
            </label>
            <label className="model-field">
              <span>{COPY.modelCustomLabel}</span>
              <input
                type="text"
                value={customModel}
                autoComplete="off"
                spellCheck={false}
                placeholder={COPY.modelCustomPlaceholder}
                onChange={(event) => {
                  setCustomModel(event.target.value);
                  resetMessage();
                }}
              />
              <small className="model-field-hint">{COPY.modelCustomHint}</small>
            </label>
            <p className="model-free-note">{COPY.modelOpenNote}</p>
          </div>
        ) : null}
      </div>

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

      <div className="model-routing">
        <h3>{COPY.modelRoutingTitle}</h3>
        <ul>
          {COPY.modelRouting.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>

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
