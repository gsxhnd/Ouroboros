//go:build unix

package persist

import (
	"os"
	"syscall"
)

// AcquireLock 以非阻塞 fcntl 独占锁持有 path（约定为 <file>.lock）。
//
// workspace.json / settings.json 都是“整文档覆盖 + revision 只在进程内
// 比较”的写法：同一数据目录跑两个实例时，后写的进程会用自己较旧的整份
// 文档覆盖对方的更新，revision 校验形同虚设，结果是无告警的数据丢失。
// fcntl 锁是进程级的（同进程重复获取成功，测试不受影响），跨进程则立刻
// 失败，第二个实例启动时得到明确报错而不是静默互踩。
//
// 返回的释放函数通常不调用：锁随进程退出（fd 关闭）自动释放。
func AcquireLock(path string) (func(), error) {
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	operation := &syscall.Flock_t{
		Type:   syscall.F_WRLCK,
		Whence: int16(0), // SEEK_SET：锁整个文件
	}
	if err := syscall.FcntlFlock(f.Fd(), syscall.F_SETLK, operation); err != nil {
		_ = f.Close()
		return nil, err
	}
	return func() {
		_ = syscall.FcntlFlock(f.Fd(), syscall.F_SETLKW, &syscall.Flock_t{Type: syscall.F_UNLCK})
		_ = f.Close()
	}, nil
}
