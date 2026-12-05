/** Giao diện Sáng/Tối. Chưa bấm nút thì theo cài đặt của máy; đã bấm thì nhớ trên trình duyệt đó. */
export const THEME_KEY = "theme";
export const THEME_BOOT = `(function(){var t;try{t=localStorage.getItem("${THEME_KEY}")}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;
