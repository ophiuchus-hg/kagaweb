import React, { useState, useEffect, useRef } from 'react';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import { 
  ZoomIn, 
  ZoomOut, 
  Maximize2, 
  Download, 
  Search, 
  SlidersHorizontal,
  Layers,
  Grab,
  CheckSquare,
  Square
} from 'lucide-react';

// 画像のBlobからアスペクト比（横/縦）を非同期取得するヘルパー
const getAspect = (blob) => {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const aspect = img.naturalWidth / img.naturalHeight;
      URL.revokeObjectURL(url);
      resolve(aspect);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(4 / 3); // エラー時は標準の4:3を返す
    };
    img.src = url;
  });
};

function App() {
  // 簡易パスワード認証状態 (セッションキャッシュから復元)
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => sessionStorage.getItem('kagaweb_auth') === 'true'
  );
  const [inputPassword, setInputPassword] = useState('');
  const [authError, setAuthError] = useState('');

  const [data, setData] = useState({ sections: [], pins: [] });
  const [filteredPins, setFilteredPins] = useState([]);
  const [selectedPinIds, setSelectedPinIds] = useState(new Set());
  const [activePinId, setActivePinId] = useState(null);

  // 認証の処理 (パスワード "kaga2026" のSHA-256ハッシュで検証)
  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    
    try {
      const msgBuffer = new TextEncoder().encode(inputPassword);
      const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
      
      const targetHash = '266ee5f26f650494f48ccd23d77ec0e019dc3d658876eab368e130ec7403cdc5';
      
      if (hashHex === targetHash) {
        sessionStorage.setItem('kagaweb_auth', 'true');
        setIsAuthenticated(true);
      } else {
        setAuthError('パスワードが正しくありません。');
      }
    } catch (err) {
      console.error('Crypto error:', err);
      // フォールバック比較
      if (inputPassword === 'kaga2026') {
        sessionStorage.setItem('kagaweb_auth', 'true');
        setIsAuthenticated(true);
      } else {
        setAuthError('パスワードが正しくありません。');
      }
    }
  };
  
  // ズームとスクロール制御
  const [zoom, setZoom] = useState(0.8); // 初期ズーム: 80%
  const canvasContainerRef = useRef(null);
  const sidebarRef = useRef(null);
  
  // マウスドラッグによる移動（パン）用
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef({ x: 0, y: 0, scrollLeft: 0, scrollTop: 0, hasMoved: false });
  

  
  // サイドバーの左右ドラッグリサイズ制御
  const [sidebarWidth, setSidebarWidth] = useState(480); // 初期幅 480px
  const isResizingRef = useRef(false);

  const startResizing = (e) => {
    isResizingRef.current = true;
    document.addEventListener('mousemove', handleMouseMoveResizer);
    document.addEventListener('mouseup', stopResizing);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  };

  const handleMouseMoveResizer = (e) => {
    if (!isResizingRef.current) return;
    const newWidth = window.innerWidth - e.clientX;
    // 最小320px, 最大800pxの範囲に制限
    if (newWidth >= 320 && newWidth <= 800) {
      setSidebarWidth(newWidth);
    }
  };

  const stopResizing = () => {
    isResizingRef.current = false;
    document.removeEventListener('mousemove', handleMouseMoveResizer);
    document.removeEventListener('mouseup', stopResizing);
    document.body.style.cursor = '';
    document.body.style.userSelect = '';
  };
  
  // ドラッグ＆ドロップ並び替え用
  const [draggedIndex, setDraggedIndex] = useState(null);
  const [isExporting, setIsExporting] = useState(false);

  // データ取得
  useEffect(() => {
    fetch('/data/data.json')
      .then(res => res.json())
      .then(jsonData => {
        setData(jsonData);
        setFilteredPins(jsonData.pins || []);
        // 初期状態ですべてのピンを選択状態にする
        if (jsonData.pins) {
          setSelectedPinIds(new Set(jsonData.pins.map(p => p.pinId)));
        }
      })
      .catch(err => console.error('Error fetching API data:', err));
  }, []);



  // Excel風ズーム操作 (Ctrl + マウスホイール)
  const handleWheel = (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      const zoomFactor = 0.08;
      let newZoom = zoom + (e.deltaY < 0 ? zoomFactor : -zoomFactor);
      newZoom = Math.max(0.4, Math.min(4.0, newZoom)); // 40%〜400%
      setZoom(newZoom);
    }
  };

  // 全画面フィット
  const handleResetZoom = () => {
    if (canvasContainerRef.current) {
      const containerWidth = canvasContainerRef.current.clientWidth;
      // 元画像幅 4961px に対してコンテナ幅に収まるようズームを計算
      const fitZoom = Math.max(0.2, Math.min(1.2, containerWidth / 4961));
      setZoom(fitZoom);
    }
  };

  // スライダーによるズーム
  const handleZoomSliderChange = (e) => {
    setZoom(parseFloat(e.target.value));
  };

  // マウスドラッグによる移動（パン）用ハンドラ
  const handleMouseDown = (e) => {
    if (e.button !== 0) return; // 左クリックのみ
    if (!canvasContainerRef.current) return;
    
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: canvasContainerRef.current.scrollLeft,
      scrollTop: canvasContainerRef.current.scrollTop,
      hasMoved: false
    };
  };

  const handleMouseMove = (e) => {
    if (!isPanning) return;
    if (!canvasContainerRef.current) return;

    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;

    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      panStartRef.current.hasMoved = true;
    }

    canvasContainerRef.current.scrollLeft = panStartRef.current.scrollLeft - dx;
    canvasContainerRef.current.scrollTop = panStartRef.current.scrollTop - dy;
  };

  const handleMouseUp = () => {
    setIsPanning(false);
  };

  // ピンクリック時の挙動 (右側サブへスクロール & アクティブ化)
  const handlePinClick = (e, pinId, recordNo) => {
    // ドラッグ移動が発生していたらクリック処理はキャンセル
    if (panStartRef.current.hasMoved) {
      e.stopPropagation();
      return;
    }
    setActivePinId(pinId);
    
    const cardElement = document.getElementById(`card-${recordNo}`);
    const container = sidebarRef.current;
    
    if (cardElement && container) {
      const containerRect = container.getBoundingClientRect();
      const cardRect = cardElement.getBoundingClientRect();
      const relativeTop = cardRect.top - containerRect.top + container.scrollTop;
      const targetScrollTop = relativeTop - (containerRect.height / 2) + (cardRect.height / 2);
      
      container.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior: 'smooth'
      });
    }
  };

  // 右側カードホバー/クリック時の挙動 (ピンのZオーダーと強調 & メイン中央スクロール)
  const handleCardFocus = (pinId) => {
    setActivePinId(pinId);
    
    // ピンをメインビューアの中央にスクロールさせる
    if (data.pins && canvasContainerRef.current) {
      const pin = data.pins.find(p => p.pinId === pinId);
      if (pin) {
        const container = canvasContainerRef.current;
        const containerWidth = container.clientWidth;
        const containerHeight = container.clientHeight;
        
        // 拡大率（zoom）を考慮したピンの絶対座標（px）
        const pinX = 4961 * zoom * pin.xRatio;
        const pinY = 5262 * zoom * pin.yRatio;
        
        // ピンが中央に位置するようにスクロール位置を計算
        const targetScrollLeft = pinX - (containerWidth / 2);
        const targetScrollTop = pinY - (containerHeight / 2);
        
        container.scrollTo({
          left: Math.max(0, targetScrollLeft),
          top: Math.max(0, targetScrollTop),
          behavior: 'smooth'
        });
      }
    }
  };

  // チェックボックス選択
  const handleToggleSelect = (pinId) => {
    const nextSelected = new Set(selectedPinIds);
    if (nextSelected.has(pinId)) {
      nextSelected.delete(pinId);
    } else {
      nextSelected.add(pinId);
    }
    setSelectedPinIds(nextSelected);
  };

  // 全選択・全解除
  const handleToggleSelectAll = () => {
    if (selectedPinIds.size === filteredPins.length) {
      setSelectedPinIds(new Set());
    } else {
      setSelectedPinIds(new Set(filteredPins.map(p => p.pinId)));
    }
  };

  // HTML5 Drag and Drop による並び替え
  const handleDragStart = (e, index) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    // ゴースト画像のカスタム設定（必要なら）
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    
    const newPins = [...filteredPins];
    const draggedItem = newPins[draggedIndex];
    newPins.splice(draggedIndex, 1);
    newPins.splice(index, 0, draggedItem);
    
    setDraggedIndex(index);
    setFilteredPins(newPins);
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
  };

  // exceljsを使用したA4画像埋め込み帳票エクスポート
  const handleExportExcel = async () => {
    const exportQueue = filteredPins.filter(pin => selectedPinIds.has(pin.pinId));
    if (exportQueue.length === 0) {
      alert("出力対象のデータが選択されていません。");
      return;
    }

    setIsExporting(true);

    try {
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('腐食所見帳票');

      // A4縦印刷設定
      worksheet.pageSetup = {
        paperSize: 9, // A4
        orientation: 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        margins: {
          left: 0.4,
          right: 0.4,
          top: 0.4,
          bottom: 0.4,
          header: 0.2,
          footer: 0.2
        }
      };

      // 列幅設定 (A〜Gの7列でA4幅に収める)
      worksheet.columns = [
        { key: 'colA', width: 5 },   // 連番表示・写真枠左
        { key: 'colB', width: 14 },  // 写真枠中
        { key: 'colC', width: 14 },  // 写真枠右
        { key: 'colD', width: 15 },  // 項目ラベル
        { key: 'colE', width: 10 },  // 値エリア1
        { key: 'colF', width: 10 },  // 値エリア2
        { key: 'colG', width: 18 }   // 備考・測定厚みなど
      ];

      // グリッド線の表示
      worksheet.views = [{ showGridLines: true }];

      // 各レコードをA4にレイアウト (1ページに3つ縦に配置)
      // 1つのブロックは高さ11行 (ヘッダー1行 + データ9行 + スペーサー1行)
      const rowsPerBlock = 11;

      for (let i = 0; i < exportQueue.length; i++) {
        const pin = exportQueue[i];
        const pageIdx = Math.floor(i / 3);
        const innerIdx = i % 3;
        
        // 開始行番号 (1ベース)
        const startRow = pageIdx * (rowsPerBlock * 3) + innerIdx * rowsPerBlock + 1;

        // --- ブロックヘッダー（連番） ---
        const headerRow = worksheet.getRow(startRow);
        headerRow.height = 24;
        worksheet.mergeCells(startRow, 1, startRow, 7); // A〜G列を結合
        const headerCell = worksheet.getCell(startRow, 1);
        headerCell.value = `No. ${String(i + 1).padStart(3, '0')}`;
        headerCell.font = { name: 'MS Gothic', size: 12, bold: true, color: { argb: 'FFFFFF' } };
        headerCell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: '334155' } // 濃いスレート色
        };
        headerCell.alignment = { vertical: 'middle', indent: 1 };

        // 各データ行の初期化と高さ設定
        for (let r = 1; r <= 9; r++) {
          worksheet.getRow(startRow + r).height = 18;
        }

        // 写真用の領域をマージ結合 (A列〜C列の9行分)
        worksheet.mergeCells(startRow + 1, 1, startRow + 9, 3);
        const photoPlaceholderCell = worksheet.getCell(startRow + 1, 1);
        photoPlaceholderCell.value = "写真なし";
        photoPlaceholderCell.alignment = { vertical: 'middle', horizontal: 'center' };
        photoPlaceholderCell.font = { name: 'MS Gothic', size: 9, color: { argb: '94A3B8' } };

        // 外枠罫線の設定用ヘルパー関数
        const setCellBorder = (r, c, borderStyle) => {
          worksheet.getCell(r, c).border = borderStyle;
        };

        const defaultBorder = {
          top: { style: 'thin', color: { argb: 'CBD5E1' } },
          left: { style: 'thin', color: { argb: 'CBD5E1' } },
          bottom: { style: 'thin', color: { argb: 'CBD5E1' } },
          right: { style: 'thin', color: { argb: 'CBD5E1' } }
        };

        // 右側の詳細データ属性を書き込み
        const dataItems = [
          { label: '記録番号', value: pin.recordNo || '-' },
          { label: '設置場所', value: pin.location || '-' },
          { label: '通り芯', value: `${pin.streetFrom || '-'} ${pin.streetTo ? '〜 ' + pin.streetTo : ''}` },
          { label: '部材 / サイズ', value: `${pin.member || '-'} / ${pin.memberSize || '-'}` },
          { label: '段数 / レベル', value: pin.level || '-' },
          { label: '所見タイプ', value: pin.pinType || '-' },
          { label: '腐食ランク', value: pin.corrosionRank || '-', isRank: true },
          { label: '測定厚み (mm)', value: pin.measuredThicknessMm || '-' },
          { label: '備考', value: pin.remarks || '-' }
        ];

        dataItems.forEach((item, idx) => {
          const currRow = startRow + 1 + idx;
          
          // ラベルセル (D列)
          const labelCell = worksheet.getCell(currRow, 4);
          labelCell.value = item.label;
          labelCell.font = { name: 'MS Gothic', size: 9, bold: true };
          labelCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F1F5F9' } };
          labelCell.alignment = { vertical: 'middle', horizontal: 'center' };
          labelCell.border = defaultBorder;

          // 値セル (E〜G列をマージ)
          worksheet.mergeCells(currRow, 5, currRow, 7);
          const valueCell = worksheet.getCell(currRow, 5);
          valueCell.value = item.value;
          valueCell.font = { name: 'MS Gothic', size: 9 };
          valueCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
          valueCell.border = defaultBorder;

          // 腐食ランクEなどの強調表示
          if (item.isRank) {
            if (item.value === 'E') {
              valueCell.font = { name: 'MS Gothic', size: 10, bold: true, color: { argb: 'F43F5E' } }; // 赤
              valueCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE4E6' } };
            } else if (item.value === 'D') {
              valueCell.font = { name: 'MS Gothic', size: 10, bold: true, color: { argb: 'D97706' } }; // オレンジ
              valueCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FEF3C7' } };
            }
          }
        });

        // 写真・データ枠の周りに外枠の罫線を設定
        for (let r = 1; r <= 9; r++) {
          for (let c = 1; c <= 3; c++) {
            setCellBorder(startRow + r, c, defaultBorder);
          }
        }

        // スペーサー行 (ブロック間)
        worksheet.getRow(startRow + 10).height = 12;

        // 3件目（ページの最後）に改ページを挿入
        if (innerIdx === 2 && i < exportQueue.length - 1) {
          worksheet.getRow(startRow + 10).addPageBreak();
        }

        // クローズアップ画像をダウンロードしてExcelへ埋め込む
        if (pin.closeupPhotoFile) {
          try {
            const photoUrl = `/data/closeup_photos/${pin.closeupPhotoFile}`;
            const response = await fetch(photoUrl);
            if (response.ok) {
              const blob = await response.blob();
              const arrayBuffer = await blob.arrayBuffer();
              
              // 画像の元のアスペクト比を取得
              const aspect = await getAspect(blob);
              
              const imageId = workbook.addImage({
                buffer: arrayBuffer,
                extension: 'jpeg',
              });

              // セル枠（約幅230px, 高さ160px）に収まるアスペクト比を維持したサイズを計算
              const maxW = 230;
              const maxH = 160;
              let imgW = maxW;
              let imgH = imgW / aspect;
              if (imgH > maxH) {
                imgH = maxH;
                imgW = imgH * aspect;
              }

              // tlのみを指定し、サイズはextで指定することでアスペクト比を維持して埋め込む
              worksheet.addImage(imageId, {
                tl: { col: 0.1, row: startRow + 1.1 },
                ext: { width: imgW, height: imgH },
                editAs: 'oneCell'
              });
              // プレースホルダーの文字を消去
              photoPlaceholderCell.value = "";
            }
          } catch (imgErr) {
            console.error(`Failed to embed image ${pin.closeupPhotoFile}:`, imgErr);
            photoPlaceholderCell.value = "画像読込失敗";
          }
        }
      }

      // エクスポートファイルの書き出し
      const buffer = await workbook.xlsx.writeBuffer();
      const fileBlob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      saveAs(fileBlob, `構造物腐食調査報告書_${new Date().toISOString().slice(0,10)}.xlsx`);

    } catch (err) {
      console.error('Error generating Excel report:', err);
      alert('Excelファイルの出力中にエラーが発生しました。');
    } finally {
      setIsExporting(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="auth-overlay">
        <form className="auth-card" onSubmit={handleAuthSubmit}>
          <div className="auth-logo">📍</div>
          <h2 className="auth-title">構造物腐食マッピング</h2>
          <p className="auth-subtitle">このシステムはパスワードで保護されています。</p>
          
          <div className="auth-form-group">
            <input 
              type="password" 
              className={`auth-input ${authError ? 'error' : ''}`}
              placeholder="パスワードを入力してください"
              value={inputPassword}
              onChange={(e) => setInputPassword(e.target.value)}
              autoFocus
            />
            {authError && <div className="auth-error-msg">{authError}</div>}
          </div>
          
          <button type="submit" className="btn-primary auth-btn">
            認証
          </button>
          <div className="auth-hint">初期パスワード: kaga2026</div>
        </form>
      </div>
    );
  }

  return (
    <div className="app-container" style={{ gridTemplateColumns: `1fr 6px ${sidebarWidth}px` }}>
      {/* メイン: 左側全体図表示 */}
      <div className="main-viewer">
        <div className="viewer-header">
          <div className="viewer-title">
            <h1>構造物腐食ピンマッピング</h1>
            <p>
              {data.sections[0] ? `${data.sections[0].rackNo} - ${data.sections[0].face}` : '読込中...'} 
              （全 {data.pins ? data.pins.length : 0} 箇所）
            </p>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn-icon" onClick={handleResetZoom} title="全画面にフィット">
              <Maximize2 size={18} />
            </button>
          </div>
        </div>

        {/* キャンバス */}
        <div 
          className="canvas-container" 
          ref={canvasContainerRef}
          onWheel={handleWheel}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onMouseLeave={handleMouseUp}
          style={{ 
            cursor: isPanning ? 'grabbing' : 'grab',
            userSelect: 'none' 
          }}
        >
          <div 
            className="canvas-wrapper"
            style={{ 
              width: `${4961 * zoom}px`, 
              height: `${5262 * zoom}px` 
            }}
          >
            {/* 全体図面画像 */}
            <img 
              className="overview-image"
              src="/data/overview_photos/Area4-X-S01-overview.jpg" 
              alt="Overview Map" 
              style={{ width: '100%', height: '100%' }}
            />

            {/* マッピングされたピンのプロット */}
            {filteredPins.map((pin) => {
              const isActive = activePinId === pin.pinId;
              return (
                <div
                  key={pin.pinId}
                  className={`pin ${isActive ? 'active' : ''}`}
                  style={{
                    left: `${pin.xRatio * 100}%`,
                    top: `${pin.yRatio * 100}%`
                  }}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    panStartRef.current.hasMoved = false; // 前回のドラッグフラグをリセット
                  }}
                  onClick={(e) => handlePinClick(e, pin.pinId, pin.recordNo)}
                  title={`${pin.recordNo} (${pin.pinType})`}
                >
                  <div className="pin-marker" />
                </div>
              );
            })}
          </div>
        </div>

        {/* ズームスライダー (Excel風) */}
        <div className="viewer-controls">
          <button className="btn-icon" onClick={() => setZoom(z => Math.max(0.4, z - 0.1))}>
            <ZoomOut size={16} />
          </button>
          <input 
            type="range" 
            className="zoom-slider"
            min="0.4" 
            max="3.0" 
            step="0.05"
            value={zoom}
            onChange={handleZoomSliderChange}
          />
          <button className="btn-icon" onClick={() => setZoom(z => Math.min(3.0, z + 0.1))}>
            <ZoomIn size={16} />
          </button>
          <span className="zoom-label">{Math.round(zoom * 100)}%</span>
        </div>
      </div>
      
      {/* スプリッター (左右ドラッグ用) */}
      <div className="resizer-bar" onMouseDown={startResizing} />

      {/* サブ: 右側詳細リスト */}
      <div className="sidebar" style={{ width: `${sidebarWidth}px` }}>
        <div className="sidebar-header">
          <h2>所見レコード詳細</h2>
        </div>

        {/* 一括操作バー */}
        <div className="action-bar">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button 
              className="btn-icon" 
              onClick={handleToggleSelectAll} 
              title={selectedPinIds.size === filteredPins.length ? "全選択解除" : "全選択"}
            >
              {selectedPinIds.size === filteredPins.length ? <CheckSquare size={18} /> : <Square size={18} />}
            </button>
            <span className="stats-text">
              選択中: {selectedPinIds.size} / {filteredPins.length} 件
            </span>
          </div>
          
          <button 
            className="btn-primary" 
            onClick={handleExportExcel}
            disabled={selectedPinIds.size === 0 || isExporting}
          >
            <Download size={16} />
            {isExporting ? '出力中...' : 'Excel出力'}
          </button>
        </div>

        {/* 詳細カードの縦スクロールリスト（ドラッグ可能） */}
        <div className="records-list" ref={sidebarRef}>
          {filteredPins.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>
              該当するレコードがありません
            </div>
          ) : (
            filteredPins.map((pin, index) => {
              const isSelected = selectedPinIds.has(pin.pinId);
              const isActive = activePinId === pin.pinId;
              
              return (
                <div
                  id={`card-${pin.recordNo}`}
                  key={pin.pinId}
                  className={`record-card ${isActive ? 'active' : ''} ${draggedIndex === index ? 'dragging' : ''}`}
                  draggable
                  onDragStart={(e) => handleDragStart(e, index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDragEnd={handleDragEnd}
                  onMouseEnter={() => handleCardFocus(pin.pinId)}
                >
                  <div className="record-card-header">
                    <div className="card-title-area">
                      <input 
                        type="checkbox" 
                        className="checkbox-custom"
                        checked={isSelected}
                        onChange={() => handleToggleSelect(pin.pinId)}
                      />
                      <span className="record-no">{pin.recordNo}</span>
                      <span className="sort-number" style={{ fontSize: '0.75rem', opacity: 0.6 }}>
                        (出力順: #{index + 1})
                      </span>
                    </div>
                    <div className="drag-handle" title="ドラッグして並び替え">
                      <Grab size={16} />
                    </div>
                  </div>

                  <div className="card-content">
                    {/* クローズアップ写真 */}
                    <div className="photo-wrapper">
                      {pin.closeupPhotoFile ? (
                        <img 
                          className="closeup-photo"
                          src={`/data/closeup_photos/${pin.closeupPhotoFile}`} 
                          alt="Closeup"
                          loading="lazy"
                        />
                      ) : (
                        <div className="no-photo">写真なし</div>
                      )}
                    </div>

                    {/* 詳細テキストデータ */}
                    <div className="data-details">
                      <div className="detail-item">
                        <span className="detail-label">設置場所</span>
                        <span className="detail-value" title={pin.location}>{pin.location || '-'}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">通り芯</span>
                        <span className="detail-value" title={`${pin.streetFrom || ''} ${pin.streetTo ? '〜 ' + pin.streetTo : ''}`}>
                          {pin.streetFrom || '-'} {pin.streetTo ? `〜 ${pin.streetTo}` : ''}
                        </span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">部材</span>
                        <span className="detail-value" title={pin.member}>{pin.member || '-'}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">サイズ</span>
                        <span className="detail-value" title={pin.memberSize}>{pin.memberSize || '-'}</span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">腐食ランク</span>
                        <span className={`detail-value rank-${pin.corrosionRank}`}>
                          {pin.corrosionRank || '-'}
                        </span>
                      </div>
                      <div className="detail-item">
                        <span className="detail-label">測定厚み</span>
                        <span className="detail-value">
                          {pin.measuredThicknessMm ? `${pin.measuredThicknessMm} mm` : '-'}
                        </span>
                      </div>
                      <div className="detail-item remarks-item">
                        <span className="detail-label">備考</span>
                        <span className="detail-value" title={pin.remarks} style={{ whiteSpace: 'normal', overflow: 'visible' }}>
                          {pin.remarks || '-'}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default App;
