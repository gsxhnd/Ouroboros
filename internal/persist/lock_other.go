//go:build !unix

package persist

// AcquireLock 在没有 fcntl 的平台（Windows）退化为无锁：单实例部署不受
// 影响，双实例互踩的风险由部署方避免。
func AcquireLock(path string) (func(), error) {
	return func() {}, nil
}
