import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useState, useEffect } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface UserJourneyData {
  id: string;
  name: string;
  encryptedValue: number;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [journeys, setJourneys] = useState<UserJourneyData[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingJourney, setCreatingJourney] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newJourneyData, setNewJourneyData] = useState({ name: "", value: "", description: "" });
  const [selectedJourney, setSelectedJourney] = useState<UserJourneyData | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterVerified, setFilterVerified] = useState(false);
  const [userOperations, setUserOperations] = useState<string[]>([]);
  const [stats, setStats] = useState({ total: 0, verified: 0, averageValue: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized || fhevmInitializing) return;
      
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('FHEVM init failed:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };

    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      try {
        await loadData();
        if (isConnected) {
          const contract = await getContractReadOnly();
          if (contract) setContractAddress(await contract.getAddress());
        }
      } finally {
        setLoading(false);
      }
    };

    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) {
        setJourneys([]);
        return;
      }
      
      const businessIds = await contract.getAllBusinessIds();
      const journeysList: UserJourneyData[] = [];
      
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          journeysList.push({
            id: businessId,
            name: businessData.name,
            encryptedValue: 0,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading journey data:', e);
        }
      }
      
      setJourneys(journeysList);
      updateStats(journeysList);
      addUserOperation("Data refreshed from blockchain");
    } catch (e) {
      console.error('Failed to load data:', e);
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Failed to load blockchain data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      setJourneys([]);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const updateStats = (data: UserJourneyData[]) => {
    const total = data.length;
    const verified = data.filter(j => j.isVerified).length;
    const avgValue = data.length > 0 
      ? data.reduce((sum, j) => sum + (j.isVerified ? j.decryptedValue : 0), 0) / verified || 0
      : 0;
    
    setStats({ total, verified, averageValue: Math.round(avgValue) });
  };

  const addUserOperation = (operation: string) => {
    const timestamp = new Date().toLocaleTimeString();
    setUserOperations(prev => [`${timestamp}: ${operation}`, ...prev.slice(0, 9)]);
  };

  const handleCreateClick = () => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to create data" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Wait for FHEVM initialization" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return;
    }
    
    setShowCreateModal(true);
  };

  const createJourney = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    
    setCreatingJourney(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating with FHE encryption..." });
    
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("No contract");
      
      const value = parseInt(newJourneyData.value) || 0;
      const businessId = `journey-${Date.now()}`;
      
      const encryptedResult = await encrypt(contractAddress, address, value);
      
      const tx = await contract.createBusinessData(
        businessId,
        newJourneyData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        0,
        0,
        newJourneyData.description
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for confirmation..." });
      await tx.wait();
      
      setTransactionStatus({ visible: true, status: "success", message: "Journey created!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      await loadData();
      addUserOperation(`Created journey: ${newJourneyData.name}`);
      setShowCreateModal(false);
      setNewJourneyData({ name: "", value: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected") 
        ? "Transaction rejected" 
        : "Creation failed";
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingJourney(false); 
    }
  };

  const handleDecryptClick = async (businessId: string) => {
    if (!isConnected) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Connect wallet to decrypt" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    if (!isInitialized) {
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "FHEVM not initialized" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null;
    }
    
    return await decryptData(businessId);
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption..." });
      
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      
      await loadData();
      addUserOperation(`Decrypted journey: ${businessId}`);
      
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted successfully!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      
      return Number(clearValue);
      
    } catch (e: any) { 
      if (e.message?.includes("already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        
        await loadData();
        return null;
      }
      
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed" 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const filteredJourneys = journeys.filter(journey => {
    const matchesSearch = journey.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                         journey.description.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = !filterVerified || journey.isVerified;
    return matchesSearch && matchesFilter;
  });

  const renderFunnelChart = () => {
    const stages = ["Visitors", "Engaged", "Converted", "Retained", "Advocates"];
    const values = [100, 75, 50, 30, 15];
    
    return (
      <div className="funnel-chart">
        {stages.map((stage, index) => (
          <div key={stage} className="funnel-stage">
            <div className="stage-label">{stage}</div>
            <div className="stage-bar" style={{ width: `${values[index]}%` }}>
              <span className="stage-value">{values[index]}%</span>
            </div>
          </div>
        ))}
      </div>
    );
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "FHE system is available" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
        addUserOperation("Checked system availability");
      }
    } catch (e) {
      console.error('Availability check failed:', e);
    }
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading FHE Journey Analyzer...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo-section">
          <h1 className="logo-text">FHE Journey Pro</h1>
          <div className="logo-subtitle">Private Web3 User Journey Analytics</div>
        </div>
        
        <div className="header-actions">
          <div className="search-box">
            <input 
              type="text" 
              placeholder="Search journeys..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <button 
            onClick={checkAvailability} 
            className="available-btn"
          >
            Check FHE Status
          </button>
          <button 
            onClick={handleCreateClick} 
            className={`create-btn ${!isConnected || !isInitialized ? 'disabled' : ''}`}
          >
            + New Journey
          </button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      
      <div className="main-dashboard">
        <div className="dashboard-left">
          <div className="stats-panel">
            <h3>Journey Analytics</h3>
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-label">Total Journeys</div>
                <div className="stat-value">{stats.total}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Verified Data</div>
                <div className="stat-value">{stats.verified}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Avg Value</div>
                <div className="stat-value">{stats.averageValue}</div>
              </div>
            </div>
          </div>
          
          <div className="funnel-panel">
            <h3>Conversion Funnel</h3>
            {renderFunnelChart()}
          </div>
          
          <div className="operations-panel">
            <h3>Recent Operations</h3>
            <div className="operations-list">
              {userOperations.map((op, index) => (
                <div className="operation-item" key={index}>{op}</div>
              ))}
            </div>
          </div>
        </div>
        
        <div className="dashboard-right">
          <div className="journeys-header">
            <h2>User Journeys</h2>
            <div className="header-controls">
              <label className="filter-toggle">
                <input 
                  type="checkbox" 
                  checked={filterVerified}
                  onChange={(e) => setFilterVerified(e.target.checked)}
                />
                Verified Only
              </label>
              <button 
                onClick={loadData} 
                className="refresh-btn" 
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="journeys-list">
            {filteredJourneys.length === 0 ? (
              <div className="no-journeys">
                <p>No journeys found</p>
                <button 
                  className="create-btn"
                  onClick={handleCreateClick}
                >
                  Create First Journey
                </button>
              </div>
            ) : filteredJourneys.map((journey) => (
              <div 
                className={`journey-item ${journey.isVerified ? "verified" : ""}`} 
                key={journey.id}
                onClick={() => setSelectedJourney(journey)}
              >
                <div className="journey-main">
                  <div className="journey-title">{journey.name}</div>
                  <div className="journey-desc">{journey.description}</div>
                </div>
                <div className="journey-meta">
                  <div className="meta-item">
                    <span>Created:</span>
                    <span>{new Date(journey.timestamp * 1000).toLocaleDateString()}</span>
                  </div>
                  <div className="meta-item">
                    <span>Status:</span>
                    <span className={`status-badge ${journey.isVerified ? "verified" : "pending"}`}>
                      {journey.isVerified ? "✅ Verified" : "🔐 Encrypted"}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h2>Create New Journey</h2>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="fhe-notice">
                <strong>FHE Encryption Process</strong>
                <p>Journey data will be encrypted with FHE technology</p>
              </div>
              
              <div className="form-group">
                <label>Journey Name *</label>
                <input 
                  type="text" 
                  value={newJourneyData.name} 
                  onChange={(e) => setNewJourneyData({...newJourneyData, name: e.target.value})} 
                  placeholder="Enter journey name..." 
                />
              </div>
              
              <div className="form-group">
                <label>Conversion Value (Integer) *</label>
                <input 
                  type="number" 
                  value={newJourneyData.value} 
                  onChange={(e) => setNewJourneyData({...newJourneyData, value: e.target.value})} 
                  placeholder="Enter numeric value..." 
                />
                <div className="input-hint">FHE Encrypted Integer</div>
              </div>
              
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newJourneyData.description} 
                  onChange={(e) => setNewJourneyData({...newJourneyData, description: e.target.value})} 
                  placeholder="Describe this user journey..." 
                />
              </div>
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createJourney} 
                disabled={creatingJourney || isEncrypting || !newJourneyData.name || !newJourneyData.value} 
                className="submit-btn"
              >
                {creatingJourney || isEncrypting ? "Encrypting..." : "Create Journey"}
              </button>
            </div>
          </div>
        </div>
      )}
      
      {selectedJourney && (
        <div className="modal-overlay">
          <div className="detail-modal">
            <div className="modal-header">
              <h2>Journey Details</h2>
              <button onClick={() => setSelectedJourney(null)} className="close-modal">&times;</button>
            </div>
            
            <div className="modal-body">
              <div className="journey-info">
                <div className="info-row">
                  <span>Name:</span>
                  <strong>{selectedJourney.name}</strong>
                </div>
                <div className="info-row">
                  <span>Description:</span>
                  <span>{selectedJourney.description}</span>
                </div>
                <div className="info-row">
                  <span>Creator:</span>
                  <span>{selectedJourney.creator.substring(0, 6)}...{selectedJourney.creator.substring(38)}</span>
                </div>
                <div className="info-row">
                  <span>Created:</span>
                  <span>{new Date(selectedJourney.timestamp * 1000).toLocaleString()}</span>
                </div>
              </div>
              
              <div className="data-section">
                <h3>Encrypted Data</h3>
                <div className="data-display">
                  <div className="data-value">
                    {selectedJourney.isVerified ? 
                      `${selectedJourney.decryptedValue} (Decrypted)` : 
                      "🔒 FHE Encrypted"
                    }
                  </div>
                  {!isConnected ? (
                    <button className="decrypt-btn disabled">Connect Wallet to Decrypt</button>
                  ) : (
                    <button 
                      className={`decrypt-btn ${selectedJourney.isVerified ? 'decrypted' : ''}`}
                      onClick={() => handleDecryptClick(selectedJourney.id)}
                      disabled={isDecrypting || fheIsDecrypting}
                    >
                      {isDecrypting || fheIsDecrypting ? "Decrypting..." : 
                       selectedJourney.isVerified ? "✅ Verified" : "🔓 Decrypt with FHE"}
                    </button>
                  )}
                </div>
              </div>
              
              {selectedJourney.isVerified && (
                <div className="analysis-section">
                  <h3>FHE Analytics</h3>
                  <div className="analysis-grid">
                    <div className="analysis-card">
                      <div className="analysis-label">Privacy Score</div>
                      <div className="analysis-value">{100 - selectedJourney.decryptedValue % 100}</div>
                    </div>
                    <div className="analysis-card">
                      <div className="analysis-label">Conversion Rate</div>
                      <div className="analysis-value">{selectedJourney.decryptedValue % 100}%</div>
                    </div>
                  </div>
                </div>
              )}
            </div>
            
            <div className="modal-footer">
              <button onClick={() => setSelectedJourney(null)} className="close-btn">Close</button>
            </div>
          </div>
        </div>
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;