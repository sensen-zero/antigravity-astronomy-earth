@echo off
chcp 65001 >nul
echo 正在同步最新向日葵 9 号（Himawari-9）10 分钟原生实时卫星云图并渲染原生 2K 静态实时昼夜 3D 地球壁纸（零假循环 / 零云层摇摆）...
node "%~dp0update-earth.mjs" --force --verbose
if %errorlevel%==0 (
  echo 更新完成！Antigravity 会自动刷新壁纸。
) else (
  echo 更新失败，请检查网络连接或查看 sync.log。
)
pause
