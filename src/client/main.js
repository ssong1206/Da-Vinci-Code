/** 진입점: 화면 이벤트를 연결하고 3D 장면을 시작한다 */
import { bindGameUi } from './game/presenter.js';
import { bindLobby, resumeActiveRoom } from './ui/lobby.js';
import { bindTeacher } from './ui/teacher.js';
import { initThree } from './three/scene.js';

bindGameUi();
bindLobby();
bindTeacher();
initThree();
resumeActiveRoom(); // 새로고침해도 방에 자동으로 복귀
