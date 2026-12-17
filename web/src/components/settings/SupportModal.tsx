import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Camera, Car, Coffee, Info, X } from 'lucide-react';
import supportQrImg from '../../assets/cloudtips-qr.png';
import autostatQrImg from '../../assets/autostatpro-qr.png';

const RAW_APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.length > 0 ? __APP_VERSION__ : '1.0.1';
const RAW_GIT_SHA =
  typeof __APP_GIT_SHA__ === 'string' && __APP_GIT_SHA__.length > 0 ? __APP_GIT_SHA__ : 'local';

export const APP_VERSION = `v${RAW_APP_VERSION}`;
export const APP_BUILD_STAMP = `${APP_VERSION} · ${RAW_GIT_SHA}`;
export const DEVELOPER_NAME = 'NorthDevStudio';
export const DEVELOPER_LOCATION = 'Россия, Санкт-Петербург, 2026 г.';
export const SUPPORT_URL_DISPLAY = 'pay.cloudtips.ru/p/b520bcbb';
export const AUTOSTAT_URL_DISPLAY = 'autostatpro.ru';

const AUTOSTAT_HIGHLIGHTS = [
  'Учёт расходов и бюджета',
  'Карта ТО · 26 позиций',
  '30+ инструментов',
  '12 графиков',
  'Офлайн OCR-сканер чеков',
  'Без подписок и рекламы',
] as const;

interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SupportModal({ isOpen, onClose }: SupportModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      data-testid="support-backdrop"
      className="sm3-support-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="support-modal-title"
        data-testid="support-modal"
        className="sm3-support-dialog"
      >
        <header className="sm3-support-header">
          <div className="sm3-support-title-wrap">
            <span className="sm3-support-icon-badge" aria-hidden="true">
              <Info strokeWidth={1.9} />
            </span>
            <h2 id="support-modal-title" className="sm3-support-title">
              О ПРИЛОЖЕНИИ И ПОДДЕРЖКА
            </h2>
            <span className="sm3-support-version font-telemetry tabular-nums">
              {APP_VERSION}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно о приложении"
            data-testid="support-close-top"
            className="sm3-support-close-btn"
          >
            <X strokeWidth={2} aria-hidden="true" />
          </button>
        </header>

        <div className="sm3-support-body">
          <section
            className="sm3-support-passport"
            aria-label="Информация о приложении и разработчике"
          >
            <div className="sm3-support-app-identity">
              <div className="sm3-support-app-title-row">
                <p className="sm3-support-app-name">Santa Fe OBD Monitor</p>
                <span
                  data-testid="support-build-stamp"
                  className="sm3-support-app-ver font-telemetry tabular-nums"
                >
                  {APP_BUILD_STAMP}
                </span>
              </div>
              <p className="sm3-support-app-sub">
                Hyundai Santa Fe III · ELM327 CAN
              </p>
            </div>

            <div className="sm3-support-dev-block" data-testid="support-developer">
              <div className="sm3-support-dev-row">
                <span className="sm3-support-dev-label">РАЗРАБОТЧИК</span>
                <span className="sm3-support-dev-pill">{DEVELOPER_NAME}</span>
              </div>
              <p className="sm3-support-dev-loc">{DEVELOPER_LOCATION}</p>
            </div>
          </section>

          <div className="sm3-support-cards">
            <section
              className="sm3-support-panel"
              aria-labelledby="support-panel-donate"
            >
              <div className="sm3-support-panel-head">
                <span className="sm3-support-panel-icon" aria-hidden="true">
                  <Coffee strokeWidth={1.9} />
                </span>
                <div className="sm3-support-panel-title-wrap">
                  <h3 id="support-panel-donate" className="sm3-support-panel-title">
                    Поддержать проект
                  </h3>
                  <span className="sm3-support-panel-eyebrow">
                    Бесплатно · без рекламы и подписок
                  </span>
                </div>
              </div>

              <p className="sm3-support-copy">
                Если приложение помогает следить за температурой АКПП,
                моточасами и здоровьем авто — можно угостить автора чаем.
              </p>

              <div className="sm3-support-panel-split">
                <div className="sm3-support-panel-meta">
                  <div className="sm3-support-pay-head">
                    <span className="sm3-support-cloudtips-badge">
                      <span
                        className="sm3-support-cloudtips-dot"
                        aria-hidden="true"
                      />
                      CloudTips
                    </span>
                    <span className="sm3-support-pay-methods">
                      СБП · SberPay · T-Pay · карты
                    </span>
                  </div>

                  <div className="sm3-support-link-box">
                    <span className="sm3-support-link-label">Ссылка</span>
                    <span className="sm3-support-link-value font-telemetry tabular-nums">
                      {SUPPORT_URL_DISPLAY}
                    </span>
                  </div>
                </div>

                <div className="sm3-support-qr-card">
                  <img
                    src={supportQrImg}
                    alt="QR-код CloudTips для поддержки проекта"
                    width={820}
                    height={820}
                    className="sm3-support-qr-img"
                  />
                  <span className="sm3-support-qr-caption">CloudTips · QR</span>
                </div>
              </div>
            </section>

            <section
              className="sm3-support-panel sm3-support-panel-project"
              aria-labelledby="support-panel-autostat"
              data-testid="support-autostat-card"
            >
              <div className="sm3-support-panel-head">
                <span
                  className="sm3-support-panel-icon sm3-support-panel-icon-autostat"
                  aria-hidden="true"
                >
                  <Car strokeWidth={1.9} />
                </span>
                <div className="sm3-support-panel-title-wrap">
                  <div className="sm3-support-autostat-title-row">
                    <h3
                      id="support-panel-autostat"
                      className="sm3-support-panel-title"
                    >
                      АвтоСтат
                    </h3>
                    <span className="sm3-support-pro-badge">PRO</span>
                  </div>
                  <span className="sm3-support-panel-eyebrow">
                    Другой автопроект автора
                  </span>
                </div>
              </div>

              <p className="sm3-support-copy">
                Попробуйте моё другое приложение для автовладельцев — учёт
                расходов на авто, карта ТО на 26 позиций и бюджет.
              </p>

              <div className="sm3-support-panel-split">
                <div className="sm3-support-panel-meta">
                  <ul className="sm3-support-chips" aria-label="Возможности АвтоСтат PRO">
                    {AUTOSTAT_HIGHLIGHTS.map((item) => (
                      <li key={item} className="sm3-support-chip">
                        {item}
                      </li>
                    ))}
                  </ul>

                  <div className="sm3-support-link-box">
                    <span className="sm3-support-link-label">Сайт</span>
                    <span className="sm3-support-link-value font-telemetry tabular-nums">
                      {AUTOSTAT_URL_DISPLAY}
                    </span>
                  </div>
                </div>

                <div className="sm3-support-qr-card">
                  <img
                    src={autostatQrImg}
                    alt="QR-код сайта autostatpro.ru — АвтоСтат PRO"
                    width={840}
                    height={840}
                    className="sm3-support-qr-img"
                  />
                  <span className="sm3-support-qr-caption sm3-support-qr-caption-autostat">
                    autostatpro.ru
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>

        <footer className="sm3-support-footer">
          <div className="sm3-support-footer-left">
            <span className="sm3-support-qr-hint">
              <Camera strokeWidth={1.9} aria-hidden="true" />
              <span>Наведите камеру смартфона на нужный QR-код</span>
            </span>
            <span className="sm3-support-footer-sep" aria-hidden="true">
              ·
            </span>
            <span className="sm3-support-footer-note">
              <span className="sm3-support-footer-dot" aria-hidden="true" />
              <span>Спасибо за поддержку проекта</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="support-close-footer"
            className="sm3-support-footer-close"
          >
            Закрыть
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
