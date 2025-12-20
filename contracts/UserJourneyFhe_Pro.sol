pragma solidity ^0.8.24;

import { FHE, euint32, externalEuint32 } from "@fhevm/solidity/lib/FHE.sol";
import { ZamaEthereumConfig } from "@fhevm/solidity/config/ZamaConfig.sol";

contract UserJourneyFhe_Pro is ZamaEthereumConfig {
    
    struct UserJourneyData {
        string dappName;                    
        euint32 encryptedValue;        
        uint256 publicValue1;          
        uint256 publicValue2;          
        string description;            
        address creator;               
        uint256 timestamp;             
        uint32 decryptedValue; 
        bool isVerified; 
    }
    

    mapping(string => UserJourneyData) public userJourneyData;
    
    string[] public journeyIds;
    
    event UserJourneyDataCreated(string indexed journeyId, address indexed creator);
    event DecryptionVerified(string indexed journeyId, uint32 decryptedValue);
    
    constructor() ZamaEthereumConfig() {
    }
    
    function createUserJourneyData(
        string calldata journeyId,
        string calldata dappName,
        externalEuint32 encryptedValue,
        bytes calldata inputProof,
        uint256 publicValue1,
        uint256 publicValue2,
        string calldata description
    ) external {
        require(bytes(userJourneyData[journeyId].dappName).length == 0, "User journey data already exists");
        
        require(FHE.isInitialized(FHE.fromExternal(encryptedValue, inputProof)), "Invalid encrypted input");
        
        userJourneyData[journeyId] = UserJourneyData({
            dappName: dappName,
            encryptedValue: FHE.fromExternal(encryptedValue, inputProof),
            publicValue1: publicValue1,
            publicValue2: publicValue2,
            description: description,
            creator: msg.sender,
            timestamp: block.timestamp,
            decryptedValue: 0,
            isVerified: false
        });
        
        FHE.allowThis(userJourneyData[journeyId].encryptedValue);
        
        FHE.makePubliclyDecryptable(userJourneyData[journeyId].encryptedValue);
        
        journeyIds.push(journeyId);
        
        emit UserJourneyDataCreated(journeyId, msg.sender);
    }
    
    function verifyDecryption(
        string calldata journeyId, 
        bytes memory abiEncodedClearValue,
        bytes memory decryptionProof
    ) external {
        require(bytes(userJourneyData[journeyId].dappName).length > 0, "User journey data does not exist");
        require(!userJourneyData[journeyId].isVerified, "Data already verified");
        
        bytes32[] memory cts = new bytes32[](1);
        cts[0] = FHE.toBytes32(userJourneyData[journeyId].encryptedValue);
        
        FHE.checkSignatures(cts, abiEncodedClearValue, decryptionProof);
        
        uint32 decodedValue = abi.decode(abiEncodedClearValue, (uint32));
        
        userJourneyData[journeyId].decryptedValue = decodedValue;
        userJourneyData[journeyId].isVerified = true;
        
        emit DecryptionVerified(journeyId, decodedValue);
    }
    
    function getEncryptedValue(string calldata journeyId) external view returns (euint32) {
        require(bytes(userJourneyData[journeyId].dappName).length > 0, "User journey data does not exist");
        return userJourneyData[journeyId].encryptedValue;
    }
    
    function getUserJourneyData(string calldata journeyId) external view returns (
        string memory dappName,
        uint256 publicValue1,
        uint256 publicValue2,
        string memory description,
        address creator,
        uint256 timestamp,
        bool isVerified,
        uint32 decryptedValue
    ) {
        require(bytes(userJourneyData[journeyId].dappName).length > 0, "User journey data does not exist");
        UserJourneyData storage data = userJourneyData[journeyId];
        
        return (
            data.dappName,
            data.publicValue1,
            data.publicValue2,
            data.description,
            data.creator,
            data.timestamp,
            data.isVerified,
            data.decryptedValue
        );
    }
    
    function getAllJourneyIds() external view returns (string[] memory) {
        return journeyIds;
    }
    
    function isAvailable() public pure returns (bool) {
        return true;
    }
}