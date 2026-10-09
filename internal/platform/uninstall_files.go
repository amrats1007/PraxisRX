package platform

// UninstallRoot is a local directory derived from an authenticated setup plan.
// Private roots additionally require the existing clinic authority ACL policy.
type UninstallRoot struct {
	Path    string
	Private bool
}

// UninstallEntry identifies one captured object, including its creation time
// to reject reused file indexes on filesystems with weaker index lifetimes.
type UninstallEntry struct {
	Path                                            string
	VolumeSerialNumber, FileIndexHigh, FileIndexLow uint32
	Directory                                       bool
	CreationTimeHigh, CreationTimeLow               uint32
}
