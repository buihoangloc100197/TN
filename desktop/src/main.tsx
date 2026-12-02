import React from 'react';
import ReactDOM from 'react-dom/client';
import { App as AntdApp, ConfigProvider, theme } from 'antd';
import viVN from 'antd/locale/vi_VN';
import { App } from './App';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={viVN}
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#22d3ee',
          colorInfo: '#38bdf8',
          colorSuccess: '#34d399',
          colorWarning: '#fbbf24',
          colorError: '#fb7185',
          colorBgBase: '#0b0f19',
          colorBgContainer: '#121827',
          colorBgElevated: '#172033',
          colorBorder: 'rgba(148, 163, 184, 0.18)',
          borderRadius: 12,
          fontFamily: "'Be Vietnam Pro', Inter, system-ui, sans-serif",
        },
        components: {
          Layout: {
            siderBg: '#0e1422',
            headerBg: '#0e1422',
            bodyBg: '#0b0f19',
          },
          Menu: {
            darkItemBg: '#0e1422',
            darkItemSelectedBg: 'rgba(34, 211, 238, 0.14)',
            darkItemSelectedColor: '#67e8f9',
          },
          Button: {
            primaryColor: '#06101c',
            fontWeight: 600,
          },
        },
      }}
    >
      <AntdApp>
        <App />
      </AntdApp>
    </ConfigProvider>
  </React.StrictMode>
);
